/**
 * Search Console cross-check.
 *
 * GSC is the closest thing to ground truth we have: it is Google's own data for
 * the property, so a SERP that disagrees badly is worth doubting. GSC averages
 * positions across locations and days, so it only upgrades confidence when it
 * broadly agrees; it never invents a position.
 */

import { and, eq, max } from "drizzle-orm";

import { db } from "@/db";
import { executeInBatches } from "@/db/runBatch";
import { rankSnapshots, rankTrackingConfigs, rankTrackingKeywords } from "@/db/schema";
import { GscService } from "@/server/features/gsc/services/GscService";
import { gradeGsc } from "./gscGrade";

const THROTTLE_HOURS = 20;

export interface GscVerifySummary {
  skipped: boolean;
  checked: number;
  matched: number;
  mismatched: number;
  upgraded: number;
  reason?: string;
}

function parseReasons(value: string | null): unknown {
  if (!value) return [];
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return [];
  }
}

function withReason(value: string | null, reason: string): string {
  const parsed = parseReasons(value);
  const list = Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  if (!list.includes(reason)) list.push(reason);
  return JSON.stringify(list);
}

function weighted(
  current: { position: number; impressions: number } | undefined,
  row: { position: number; impressions: number },
) {
  if (!current) return row;
  const impressions = current.impressions + row.impressions;
  if (impressions === 0) return row;
  return {
    impressions,
    position:
      (current.position * current.impressions + row.position * row.impressions) /
      impressions,
  };
}

export async function verifyRunWithGsc(input: {
  runId: string;
  projectId: string;
}): Promise<GscVerifySummary> {
  const empty: GscVerifySummary = {
    skipped: true,
    checked: 0,
    matched: 0,
    mismatched: 0,
    upgraded: 0,
  };

  const connection = await GscService.getConnection(input.projectId);
  if (!connection) return { ...empty, reason: "not_connected" };

  const recent = (
    await db
      .select({ last: max(rankSnapshots.gscCheckedAt) })
      .from(rankSnapshots)
      .innerJoin(
        rankTrackingKeywords,
        eq(rankTrackingKeywords.id, rankSnapshots.trackingKeywordId),
      )
      .innerJoin(
        rankTrackingConfigs,
        eq(rankTrackingConfigs.id, rankTrackingKeywords.configId),
      )
      .where(eq(rankTrackingConfigs.projectId, input.projectId))
  )[0]?.last;

  if (recent && Date.now() - new Date(recent).getTime() < THROTTLE_HOURS * 3_600_000) {
    return { ...empty, reason: "checked_recently" };
  }

  const rows = await db
    .select({
      trackingKeywordId: rankSnapshots.trackingKeywordId,
      keyword: rankSnapshots.keyword,
      device: rankSnapshots.device,
      position: rankSnapshots.position,
      verificationState: rankSnapshots.verificationState,
      providerConfidence: rankSnapshots.providerConfidence,
      anomalyReasons: rankSnapshots.anomalyReasons,
      serpDepth: rankTrackingConfigs.serpDepth,
    })
    .from(rankSnapshots)
    .innerJoin(
      rankTrackingKeywords,
      eq(rankTrackingKeywords.id, rankSnapshots.trackingKeywordId),
    )
    .innerJoin(
      rankTrackingConfigs,
      eq(rankTrackingConfigs.id, rankTrackingKeywords.configId),
    )
    .where(eq(rankSnapshots.runId, input.runId));

  if (rows.length === 0) return { ...empty, reason: "no_snapshots" };

  let performance;
  try {
    performance = await GscService.getPerformance({
      projectId: input.projectId,
      dimensions: ["query", "device"],
      dateRange: "last_7_days",
      rowLimit: 25_000,
    });
  } catch (error) {
    return {
      ...empty,
      reason: error instanceof Error ? error.message : "gsc_query_failed",
    };
  }

  const byDevice = new Map<string, { position: number; impressions: number }>();
  const byQuery = new Map<string, { position: number; impressions: number }>();

  for (const row of performance.rows) {
    const query = row.keys?.[0];
    const device = row.keys?.[1]?.toLowerCase();
    if (!query || row.impressions <= 0) continue;
    const sample = { position: row.position, impressions: row.impressions };
    if (device === "desktop" || device === "mobile") {
      byDevice.set(`${query.toLowerCase()}\u0000${device}`, sample);
    }
    byQuery.set(query.toLowerCase(), weighted(byQuery.get(query.toLowerCase()), sample));
  }

  const now = new Date().toISOString();
  const summary: GscVerifySummary = {
    skipped: false,
    checked: 0,
    matched: 0,
    mismatched: 0,
    upgraded: 0,
  };

  const updates: Array<{
    runId: string;
    trackingKeywordId: string;
    device: string;
    gscPosition: number | null;
    gscImpressions: number | null;
    gscAgreement: string;
    verificationState: string;
    providerConfidence: string;
    anomalyReasons: string | null;
  }> = [];

  for (const row of rows) {
    const sample =
      byDevice.get(`${row.keyword.toLowerCase()}\u0000${row.device}`) ??
      byQuery.get(row.keyword.toLowerCase());

    let agreement = "no_data";
    let state = row.verificationState;
    let confidence = row.providerConfidence;
    let reasons = row.anomalyReasons;
    const gscPosition = sample ? Math.round(sample.position * 10) / 10 : null;

    if (sample) {
      summary.checked += 1;
      const graded = gradeGsc({
        ourPosition: row.position,
        gscPosition: sample.position,
        impressions: sample.impressions,
        serpDepth: row.serpDepth,
        state,
        confidence,
      });
      agreement = graded.agreement;
      state = graded.state;
      confidence = graded.confidence;
      if (graded.clearReasons) reasons = null;
      if (graded.addReason) reasons = withReason(reasons, graded.addReason);
      if (graded.agreement === "match") summary.matched += 1;
      if (graded.agreement === "mismatch") summary.mismatched += 1;
      if (graded.upgraded) summary.upgraded += 1;
    }
    updates.push({
      runId: input.runId,
      trackingKeywordId: row.trackingKeywordId,
      device: row.device,
      gscPosition,
      gscImpressions: sample?.impressions ?? null,
      gscAgreement: agreement,
      verificationState: state,
      providerConfidence: confidence,
      anomalyReasons: reasons,
    });
  }

  await executeInBatches(updates, (tx, update) =>
    tx
      .update(rankSnapshots)
      .set({
        gscPosition: update.gscPosition,
        gscImpressions: update.gscImpressions,
        gscAgreement: update.gscAgreement,
        gscCheckedAt: now,
        verificationState: update.verificationState,
        providerConfidence: update.providerConfidence,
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
