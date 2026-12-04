/**
 * SERP verification. A rank is only trusted when the observation looks like a
 * real results page and a material move is confirmed by the next run.
 */

import { and, desc, eq, inArray, lt } from "drizzle-orm";

import { db } from "@/db";
import { executeInBatches } from "@/db/runBatch";
import { rankSnapshots } from "@/db/schema";

const WALL_DOMAINS = new Set([
  "google.com",
  "www.google.com",
  "consent.google.com",
  "accounts.google.com",
  "policies.google.com",
]);

const CHANGE_THRESHOLD = 3;
const MISS_SPIKE_RATIO = 0.8;
const MISS_SPIKE_MINIMUM = 5;

export interface VerifySummary {
  trusted: number;
  pending: number;
  suspect: number;
  wobble: number;
}

interface SnapshotRow {
  runId: string;
  trackingKeywordId: string;
  device: string;
  position: number | null;
  checkedAt: string;
  serpItems: string | null;
  verificationState: string;
  anomalyReasons: string | null;
}

function itemsOf(value: string | null): Array<{ domain?: string | null }> {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? (parsed as Array<{ domain?: string | null }>) : [];
  } catch {
    return [];
  }
}

function metaOf(value: string | null): { baseline?: number } {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as { baseline?: number }) : {};
  } catch {
    return {};
  }
}

function distance(a: number | null, b: number | null): number | null {
  if (a === null && b === null) return 0;
  if (a === null || b === null) return Number.POSITIVE_INFINITY;
  return Math.abs(a - b);
}

function isWall(domain: string | null | undefined): boolean {
  return Boolean(domain && WALL_DOMAINS.has(domain.toLowerCase()));
}

/**
 * Re-grades one finished run. Called after every batch is written, before the
 * run is finalized, so alerts and exports see only verified data.
 */
export async function verifyRankRun(runId: string): Promise<VerifySummary> {
  const rows = (await db
    .select({
      runId: rankSnapshots.runId,
      trackingKeywordId: rankSnapshots.trackingKeywordId,
      device: rankSnapshots.device,
      position: rankSnapshots.position,
      checkedAt: rankSnapshots.checkedAt,
      serpItems: rankSnapshots.serpItems,
      verificationState: rankSnapshots.verificationState,
      anomalyReasons: rankSnapshots.anomalyReasons,
    })
    .from(rankSnapshots)
    .where(eq(rankSnapshots.runId, runId))) as SnapshotRow[];

  if (rows.length === 0) return { trusted: 0, pending: 0, suspect: 0, wobble: 0 };

  const minCheckedAt = rows.reduce(
    (min, row) => (row.checkedAt < min ? row.checkedAt : min),
    rows[0]!.checkedAt,
  );
  const keywordIds = [...new Set(rows.map((row) => row.trackingKeywordId))];

  const prior = new Map<string, SnapshotRow>();
  for (let index = 0; index < keywordIds.length; index += 200) {
    const chunk = keywordIds.slice(index, index + 200);
    const previous = (await db
      .select({
        runId: rankSnapshots.runId,
        trackingKeywordId: rankSnapshots.trackingKeywordId,
        device: rankSnapshots.device,
        position: rankSnapshots.position,
        checkedAt: rankSnapshots.checkedAt,
        serpItems: rankSnapshots.serpItems,
        verificationState: rankSnapshots.verificationState,
        anomalyReasons: rankSnapshots.anomalyReasons,
      })
      .from(rankSnapshots)
      .where(
        and(
          inArray(rankSnapshots.trackingKeywordId, chunk),
          lt(rankSnapshots.checkedAt, minCheckedAt),
        ),
      )
      .orderBy(desc(rankSnapshots.checkedAt))) as SnapshotRow[];

    for (const row of previous) {
      const key = `${row.trackingKeywordId}:${row.device}`;
      if (!prior.has(key)) prior.set(key, row);
    }
  }

  const missing = rows.filter((row) => row.position === null).length;
  const missSpike =
    rows.length >= MISS_SPIKE_MINIMUM && missing / rows.length >= MISS_SPIKE_RATIO;

  const summary: VerifySummary = { trusted: 0, pending: 0, suspect: 0, wobble: 0 };
  const updates: Array<{
    runId: string;
    trackingKeywordId: string;
    device: string;
    confidence: string;
    verificationState: "trusted" | "pending" | "suspect" | "wobble";
    anomalyReasons: string | null;
  }> = [];

  for (const row of rows) {
    const items = itemsOf(row.serpItems);
    const reasons: string[] = [];

    if (items.length === 0) reasons.push("no_items");
    if (items.length > 0 && items.length < 3) reasons.push("thin_serp");
    if (
      items.length > 0 &&
      items.every((item) => isWall(item.domain))
    ) {
      reasons.push("login_or_consent_wall");
    }
    if (missSpike && row.position === null) reasons.push("run_miss_spike");

    let state: "trusted" | "pending" | "suspect" | "wobble" =
      reasons.length > 0 ? "suspect" : "trusted";
    let anomalyReasons: string | null =
      reasons.length > 0 ? JSON.stringify(reasons) : null;

    if (state !== "suspect") {
      const previous = prior.get(`${row.trackingKeywordId}:${row.device}`);
      if (previous) {
        const previousMeta = metaOf(previous.anomalyReasons);
        const previousDistance = distance(previous.position, row.position);

        if (previous.verificationState === "pending") {
          if (previousDistance !== null && previousDistance <= 1) {
            state = "trusted";
          } else if (
            typeof previousMeta.baseline === "number" &&
            row.position !== null &&
            Math.abs(row.position - previousMeta.baseline) <= 1
          ) {
            state = "wobble";
            anomalyReasons = JSON.stringify(["wobble_returned"]);
          } else {
            state = "pending";
            anomalyReasons = JSON.stringify({
              reason: "unconfirmed_change",
              baseline: previousMeta.baseline ?? previous.position,
            });
          }
        } else if (
          previous.verificationState === "trusted" &&
          previousDistance !== null &&
          previousDistance >= CHANGE_THRESHOLD
        ) {
          state = "pending";
          anomalyReasons = JSON.stringify({
            reason: "unconfirmed_change",
            baseline: previous.position,
          });
        }
      }
    }

    summary[state] += 1;
    updates.push({
      runId: row.runId,
      trackingKeywordId: row.trackingKeywordId,
      device: row.device,
      confidence: state === "trusted" ? "C" : "D",
      verificationState: state,
      anomalyReasons,
    });
  }

  await executeInBatches(updates, (tx, update) =>
    tx
      .update(rankSnapshots)
      .set({
        providerConfidence: update.confidence,
        verificationState: update.verificationState,
        anomalyReasons: update.anomalyReasons,
      })
      .where(
        and(
          eq(rankSnapshots.runId, update.runId),
          eq(rankSnapshots.trackingKeywordId, update.trackingKeywordId),
          eq(rankSnapshots.device, update.device as "desktop" | "mobile"),
        ),
      ),
  );

  return summary;
}