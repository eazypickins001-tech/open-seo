/**
 * Per-workspace SERP credentials. Heavy users can point rank checks at their
 * own DataForSEO account; everyone else uses the deployment key.
 */

import { eq } from "drizzle-orm";
import { env } from "cloudflare:workers";

import { db } from "@/db";
import { organizationSerpSettings } from "@/db/schema";
import { openSecret } from "@/server/ai/secret-box";

export interface SerpSettingsView {
  configured: boolean;
  provider: "dataforseo";
  updatedAt: string | null;
}

function authSecret(): string | null {
  const secret = (env as unknown as Record<string, string | undefined>).BETTER_AUTH_SECRET;
  return secret && secret.length >= 16 ? secret : null;
}

export async function getSerpSettings(organizationId: string): Promise<SerpSettingsView> {
  const rows = await db
    .select()
    .from(organizationSerpSettings)
    .where(eq(organizationSerpSettings.organizationId, organizationId))
    .limit(1);
  const row = rows[0];
  return {
    configured: Boolean(row?.keyCiphertext),
    provider: "dataforseo",
    updatedAt: row?.updatedAt ?? null,
  };
}

export async function saveSerpSettings(
  organizationId: string,
  keyCiphertext: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .insert(organizationSerpSettings)
    .values({ organizationId, provider: "dataforseo", keyCiphertext, updatedAt: now })
    .onConflictDoUpdate({
      target: organizationSerpSettings.organizationId,
      set: { keyCiphertext, updatedAt: now },
    });
}

export async function clearSerpSettings(organizationId: string): Promise<void> {
  await db
    .delete(organizationSerpSettings)
    .where(eq(organizationSerpSettings.organizationId, organizationId));
}

/** The workspace's own DataForSEO API key (base64 of login:password). */
export async function organizationDataforseoKey(
  organizationId: string,
): Promise<string | null> {
  const secret = authSecret();
  if (!secret) return null;
  const rows = await db
    .select({ keyCiphertext: organizationSerpSettings.keyCiphertext })
    .from(organizationSerpSettings)
    .where(eq(organizationSerpSettings.organizationId, organizationId))
    .limit(1);
  const ciphertext = rows[0]?.keyCiphertext;
  if (!ciphertext) return null;
  return openSecret(ciphertext, secret);
}
