/**
 * Google change watch.
 *
 * Watches the public pages Google is required to keep current and tells the
 * operator when their content changes. It does not try to interpret rankings;
 * it only makes sure a human sees the change and can decide what to ship.
 */

import { desc, eq } from "drizzle-orm";
import { env } from "cloudflare:workers";

import { db } from "@/db";
import { searchLandscapeEvents, searchLandscapeSources } from "@/db/schema";
import { hashBody, looksLikeUpdate, plainExcerpt } from "./landscapeLogic";

export interface WatchedSource {
  source: string;
  url: string;
  label: string;
}

export const WATCHED_SOURCES: WatchedSource[] = [
  {
    source: "google_status",
    url: "https://status.search.google.com/",
    label: "Google Search Status",
  },
  {
    source: "ranking_hub",
    url: "https://developers.google.com/search/docs/ranking",
    label: "Google ranking documentation",
  },
  {
    source: "core_updates",
    url: "https://developers.google.com/search/docs/ranking/core-updates",
    label: "Google core updates page",
  },
];

export interface LandscapeEventSummary {
  source: string;
  title: string;
  url: string;
}

function envValue(name: string): string | undefined {
  return (env as unknown as Record<string, string | undefined>)[name];
}

async function notifyAdmin(events: LandscapeEventSummary[]): Promise<void> {
  const apiKey = envValue("RESEND_API_KEY");
  const to = envValue("ADMIN_EMAIL");
  const from = envValue("ADMIN_ALERT_FROM") ?? "RankLens <brief@getajira.online>";

  if (!events.length) return;
  const lines = events.map((event) => `${event.title}\n${event.url}`).join("\n\n");
  if (!apiKey || !to) {
    console.log(`[landscape] admin alert (email not configured)\n${lines}`);
    return;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `RankLens: Google landscape changed (${events.length})`,
        text: `Google changed something we watch.\n\n${lines}\n\nReview before the next deploy.`,
      }),
    });
    if (!response.ok) {
      console.error(`[landscape] admin email failed: ${response.status}`);
      console.log(`[landscape] admin alert\n${lines}`);
    }
  } catch (error) {
    console.error(`[landscape] admin email failed: ${String(error)}`);
    console.log(`[landscape] admin alert\n${lines}`);
  }
}

export async function runLandscapeWatch(
  fetchImpl: typeof fetch = fetch,
): Promise<LandscapeEventSummary[]> {
  const now = new Date().toISOString();
  const created: LandscapeEventSummary[] = [];

  for (const watched of WATCHED_SOURCES) {
    try {
      const response = await fetchImpl(watched.url, {
        headers: { "user-agent": "RankLens landscape watch" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) continue;
      const body = (await response.text()).slice(0, 500_000);
      const hash = hashBody(body);

      const existing = (
        await db
          .select()
          .from(searchLandscapeSources)
          .where(eq(searchLandscapeSources.source, watched.source))
          .limit(1)
      )[0];

      if (!existing) {
        await db.insert(searchLandscapeSources).values({
          source: watched.source,
          contentHash: hash,
          checkedAt: now,
        });
        continue;
      }

      if (existing.contentHash === hash) {
        await db
          .update(searchLandscapeSources)
          .set({ checkedAt: now })
          .where(eq(searchLandscapeSources.source, watched.source));
        continue;
      }

      await db
        .update(searchLandscapeSources)
        .set({ contentHash: hash, checkedAt: now, lastChangedAt: now })
        .where(eq(searchLandscapeSources.source, watched.source));

      const update = looksLikeUpdate(body);
      const title = update
        ? `${watched.label}: update language detected`
        : `${watched.label} changed`;

      await db.insert(searchLandscapeEvents).values({
        id: crypto.randomUUID(),
        source: watched.source,
        kind: update ? "update" : "page_changed",
        title,
        summary: plainExcerpt(body),
        url: watched.url,
        startsAt: now,
        createdAt: now,
      });

      created.push({ source: watched.source, title, url: watched.url });
    } catch (error) {
      console.warn(`[landscape] ${watched.source} check failed: ${String(error)}`);
    }
  }

  await notifyAdmin(created);
  return created;
}

export async function recentLandscapeEvents() {
  const [events, sources] = await Promise.all([
    db
      .select()
      .from(searchLandscapeEvents)
      .orderBy(desc(searchLandscapeEvents.createdAt))
      .limit(50),
    db
      .select()
      .from(searchLandscapeSources)
      .orderBy(desc(searchLandscapeSources.checkedAt)),
  ]);
  return { events, sources };
}
