/** Pure helpers for the Google change watch. No env or database access. */

import { createHash } from "node:crypto";

export function hashBody(body: string): string {
  return createHash("sha256").update(body).digest("hex");
}

export function looksLikeUpdate(body: string): boolean {
  return /\b(core update|ranking update|ranking system|rolling out|algorithm update)\b/i.test(
    body,
  );
}

export function plainExcerpt(body: string): string {
  const text = body
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const marker = text.search(/core update/i);
  const start = marker > 80 ? marker - 80 : 0;
  return text.slice(start, start + 400);
}
