import { eq } from "drizzle-orm";
import { env } from "cloudflare:workers";

import { db } from "@/db";
import { organizationAiSettings, projects } from "@/db/schema";
import { openSecret } from "./secret-box";
import type { OpenRouterAccess } from "@/server/lib/openrouter";

export const RESEARCH_MODEL_PATTERN = /^[a-z0-9][a-z0-9._/-]{0,119}$/;

export interface AiSettingsView {
  configured: boolean;
  researchModel: string | null;
  updatedAt: string | null;
}

export async function getAiSettings(
  organizationId: string,
): Promise<AiSettingsView> {
  const rows = await db
    .select({
      keyCiphertext: organizationAiSettings.keyCiphertext,
      researchModel: organizationAiSettings.researchModel,
      updatedAt: organizationAiSettings.updatedAt,
    })
    .from(organizationAiSettings)
    .where(eq(organizationAiSettings.organizationId, organizationId))
    .limit(1);
  const row = rows[0];
  return {
    configured: Boolean(row?.keyCiphertext),
    researchModel: row?.researchModel ?? null,
    updatedAt: row?.updatedAt
      ? new Date(row.updatedAt as unknown as string).toISOString()
      : null,
  };
}

export async function saveAiSettings(
  organizationId: string,
  patch: { keyCiphertext?: string | null; researchModel?: string | null },
): Promise<void> {
  const now = new Date().toISOString();
  const existing = await db
    .select({ organizationId: organizationAiSettings.organizationId })
    .from(organizationAiSettings)
    .where(eq(organizationAiSettings.organizationId, organizationId))
    .limit(1);

  if (existing[0]) {
    await db
      .update(organizationAiSettings)
      .set({ ...patch, updatedAt: now })
      .where(eq(organizationAiSettings.organizationId, organizationId));
    return;
  }

  await db.insert(organizationAiSettings).values({
    organizationId,
    keyCiphertext: patch.keyCiphertext ?? null,
    researchModel: patch.researchModel ?? null,
    updatedAt: now,
  });
}

export async function clearAiSettings(organizationId: string): Promise<void> {
  await db
    .delete(organizationAiSettings)
    .where(eq(organizationAiSettings.organizationId, organizationId));
}

function authSecret(): string | null {
  const secret = Reflect.get(env, "BETTER_AUTH_SECRET") as string | undefined;
  return secret && secret.length >= 16 ? secret : null;
}

/**
 * A project's workspace may hold its own OpenRouter key. Returns null when it
 * does not, so callers fall back to the deployment key.
 */
export async function projectOpenRouter(projectId: string): Promise<{
  access: OpenRouterAccess;
  researchModel: string | null;
} | null> {
  const secret = authSecret();
  if (!secret) return null;

  const project = await db
    .select({ organizationId: projects.organizationId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  const organizationId = project[0]?.organizationId;
  if (!organizationId) return null;

  const rows = await db
    .select({
      keyCiphertext: organizationAiSettings.keyCiphertext,
      researchModel: organizationAiSettings.researchModel,
    })
    .from(organizationAiSettings)
    .where(eq(organizationAiSettings.organizationId, organizationId))
    .limit(1);
  const row = rows[0];
  if (!row?.keyCiphertext) return null;

  const apiKey = await openSecret(row.keyCiphertext, secret);
  if (!apiKey) return null;

  return { access: { apiKey }, researchModel: row.researchModel ?? null };
}
