import { createFileRoute } from "@tanstack/react-router";
import { desc } from "drizzle-orm";

import { getAuth, hasBetterAuthConfig } from "@/lib/auth";
import { db } from "@/db";
import { searchLandscapeEvents } from "@/db/schema";

const WINDOW_DAYS = 45;

function isUpdate(event: {
  kind: string;
  title: string;
  summary: string | null;
}): boolean {
  return (
    event.kind === "update" ||
    /core update|ranking update|rolling out|algorithm update/i.test(
      `${event.title} ${event.summary ?? ""}`,
    )
  );
}

export const Route = createFileRoute("/api/search-landscape/status")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        if (!hasBetterAuthConfig()) {
          return Response.json({ event: null }, { headers: { "cache-control": "no-store" } });
        }
        const session = await getAuth().api.getSession({ headers: request.headers });
        if (!session?.user) {
          return Response.json({ error: "unauthenticated" }, { status: 401 });
        }

        const cutoff = Date.now() - WINDOW_DAYS * 86_400_000;
        const rows = await db
          .select()
          .from(searchLandscapeEvents)
          .orderBy(desc(searchLandscapeEvents.createdAt))
          .limit(25);

        const event = rows.find((row) => {
          const created = new Date(row.createdAt).getTime();
          return Number.isFinite(created) && created >= cutoff && isUpdate(row);
        });

        return Response.json(
          {
            event: event
              ? {
                  title: event.title,
                  summary: event.summary,
                  url: event.url,
                  source: event.source,
                  createdAt: event.createdAt,
                }
              : null,
          },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  },
});
