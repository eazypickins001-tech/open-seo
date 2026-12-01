import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

import { getAuth, hasBetterAuthConfig } from "@/lib/auth";
import { getActiveOrganizationId } from "@/lib/auth-session";
import {
  RESEARCH_MODEL_PATTERN,
  clearAiSettings,
  getAiSettings,
  saveAiSettings,
} from "@/server/ai/user-settings";
import { sealSecret } from "@/server/ai/secret-box";

async function workspace(request: Request): Promise<string | null> {
  if (!hasBetterAuthConfig()) return null;
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session?.user) return null;
  return getActiveOrganizationId(session);
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export const Route = createFileRoute("/api/ai-settings")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const organizationId = await workspace(request);
        if (!organizationId) return json({ error: "unauthenticated" }, 401);
        return json(await getAiSettings(organizationId));
      },

      POST: async ({ request }: { request: Request }) => {
        const organizationId = await workspace(request);
        if (!organizationId) return json({ error: "unauthenticated" }, 401);

        const body = (await request.json().catch(() => null)) as
          | { apiKey?: string; researchModel?: string | null; remove?: boolean }
          | null;
        if (!body) return json({ error: "invalid body" }, 400);

        if (body.remove) {
          await clearAiSettings(organizationId);
          return json(await getAiSettings(organizationId));
        }

        const patch: { keyCiphertext?: string | null; researchModel?: string | null } = {};

        if (typeof body.apiKey === "string" && body.apiKey.trim().length > 0) {
          const apiKey = body.apiKey.trim();
          if (apiKey.length < 20 || apiKey.length > 200) {
            return json({ error: "That does not look like an API key." }, 400);
          }
          const secret = Reflect.get(env, "BETTER_AUTH_SECRET") as string | undefined;
          if (!secret || secret.length < 16) {
            return json(
              { error: "Server is missing BETTER_AUTH_SECRET, so keys cannot be stored." },
              503,
            );
          }
          patch.keyCiphertext = await sealSecret(apiKey, secret);
        }

        if (body.researchModel !== undefined) {
          const value = body.researchModel === null ? null : String(body.researchModel).trim();
          if (value !== null && value !== "" && !RESEARCH_MODEL_PATTERN.test(value)) {
            return json({ error: "Model must look like provider/model." }, 400);
          }
          patch.researchModel = value || null;
        }

        await saveAiSettings(organizationId, patch);
        return json(await getAiSettings(organizationId));
      },
    },
  },
});
