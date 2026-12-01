import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";

import { loadAiFullAnswers } from "@/server/features/ai-visibility/services/aiVisibilityResults";
import { aiResultsSchema } from "@/types/schemas/ai-visibility";

/**
 * Server-to-server export for MarketLens briefs. Bearer secret only; the app
 * session is not used because the caller has no browser. Returns the same
 * JSON shape as the in-app export.
 */
function authorized(request: Request): boolean {
  const expected = (env as unknown as Record<string, string | undefined>).AI_EXPORT_SECRET;
  if (!expected || expected.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length).trim(), "utf8");
  const want = Buffer.from(expected, "utf8");
  return given.length === want.length && timingSafeEqual(given, want);
}

export const Route = createFileRoute("/api/ai-visibility/export")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        if (!authorized(request)) {
          return Response.json({ error: "unauthorized" }, { status: 401 });
        }

        const url = new URL(request.url);
        const parsed = aiResultsSchema.safeParse(Object.fromEntries(url.searchParams));
        if (!parsed.success) {
          return Response.json(
            { error: "projectId is required" },
            { status: 400 },
          );
        }

        let loaded;
        try {
          loaded = await loadAiFullAnswers(parsed.data);
        } catch {
          // No run yet is not an error for the caller; it is an empty export.
          return Response.json(
            { exportedAt: new Date().toISOString(), projectId: parsed.data.projectId, run: null, coverage: null, answers: [] },
            { headers: { 'cache-control': 'no-store' } },
          );
        }
        const { result, answers } = loaded;
        return Response.json(
          {
            exportedAt: new Date().toISOString(),
            projectId: parsed.data.projectId,
            run: result.run,
            coverage: result.coverage,
            answers,
          },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  },
});
