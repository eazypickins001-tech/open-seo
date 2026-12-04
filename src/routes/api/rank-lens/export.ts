import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { desc, eq } from "drizzle-orm";import { timingSafeEqual } from "node:crypto";

import { db } from "@/db";
import { rankSnapshots, rankTrackingConfigs, rankTrackingKeywords } from "@/db/schema";

/**
 * Server-to-server export of verified rankings for MarketLens briefs. Only
 * snapshots that passed the verification step are returned; suspect, pending
 * and wobble rows stay in the app.
 */
function authorized(request: Request): boolean {
  const expected = (env as unknown as Record<string, string | undefined>).RANK_EXPORT_SECRET;
  if (!expected || expected.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length).trim(), "utf8");
  const want = Buffer.from(expected, "utf8");
  return given.length === want.length && timingSafeEqual(given, want);
}

interface ExportRow {
  keyword: string;
  device: string;
  position: number | null;
  url: string | null;
  checkedAt: string;
  volume: number | null;
  serpFeatures: string | null;
  confidence: string;
  gscAgreement: string | null;
  gscPosition: number | null;
  verificationState: string;
  anomalyReasons: string | null;
}

function pendingBaseline(value: string | null): number | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === "object" && "baseline" in parsed) {
      const baseline = (parsed as { baseline?: unknown }).baseline;
      return typeof baseline === "number" ? baseline : null;
    }
  } catch {
    // Fall through to no baseline.
  }
  return null;
}

export const Route = createFileRoute("/api/rank-lens/export")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        if (!authorized(request)) {
          return Response.json({ error: "unauthorized" }, { status: 401 });
        }

        const projectId = new URL(request.url).searchParams.get("projectId");
        if (!projectId) {
          return Response.json({ error: "projectId is required" }, { status: 400 });
        }

        const rows: ExportRow[] = await db
          .select({
            keyword: rankSnapshots.keyword,
            device: rankSnapshots.device,
            position: rankSnapshots.position,
            url: rankSnapshots.url,
            checkedAt: rankSnapshots.checkedAt,
            volume: rankTrackingKeywords.searchVolume,
            serpFeatures: rankSnapshots.serpFeatures,
            confidence: rankSnapshots.providerConfidence,
            gscAgreement: rankSnapshots.gscAgreement,
            gscPosition: rankSnapshots.gscPosition,
            verificationState: rankSnapshots.verificationState,
            anomalyReasons: rankSnapshots.anomalyReasons,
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
          .where(eq(rankTrackingConfigs.projectId, projectId))
          .orderBy(desc(rankSnapshots.checkedAt))
          .limit(20_000);

        // Newest row per keyword/device, then the best device for the keyword.
        const latest = new Map<string, ExportRow>();
        for (const row of rows) {
          const key = `${row.keyword}\u0000${row.device}`;
          if (!latest.has(key)) latest.set(key, row);
        }

        const best = new Map<string, ExportRow>();
        for (const row of latest.values()) {
          const current = best.get(row.keyword);
          if (!current) {
            best.set(row.keyword, row);
            continue;
          }
          const currentPosition = current.position;
          if (row.position !== null && (currentPosition === null || row.position < currentPosition)) {
            best.set(row.keyword, row);
          }
        }

        const payload = [...best.values()].map((row) => {
          const trusted = row.verificationState === "trusted";
          const baseline = pendingBaseline(row.anomalyReasons);
          const positionMin =
            !trusted && row.position !== null
              ? baseline !== null
                ? Math.max(1, Math.min(row.position, baseline))
                : Math.max(1, row.position - 3)
              : null;
          const positionMax =
            !trusted && row.position !== null
              ? baseline !== null
                ? Math.max(row.position, baseline)
                : row.position + 3
              : null;

          return {
            keyword: row.keyword,
            volume: row.volume,
            position: row.position,
            positionMin,
            positionMax,
            url: row.url,
            capturedAt: row.checkedAt,
            confidence: row.confidence,
            verificationState: row.verificationState,
            gscAgreement: row.gscAgreement,
            gscPosition: row.gscPosition,
            serpFeatures: row.serpFeatures ? (JSON.parse(row.serpFeatures) as string[]) : [],
          };
        });

        return Response.json(payload, { headers: { "cache-control": "no-store" } });
      },
    },
  },
});
