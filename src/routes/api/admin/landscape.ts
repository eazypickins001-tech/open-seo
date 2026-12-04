import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";

import { recentLandscapeEvents } from "@/server/features/search-landscape/landscapeWatch";

function authorized(request: Request): boolean {
  const expected = (env as unknown as Record<string, string | undefined>).OPENSEO_OPERATOR_SECRET;
  if (!expected || expected.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length).trim(), "utf8");
  const want = Buffer.from(expected, "utf8");
  return given.length === want.length && timingSafeEqual(given, want);
}

export const Route = createFileRoute("/api/admin/landscape")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        if (!authorized(request)) {
          return Response.json({ error: "unauthorized" }, { status: 401 });
        }
        return Response.json(await recentLandscapeEvents(), {
          headers: { "cache-control": "no-store" },
        });
      },
    },
  },
});
