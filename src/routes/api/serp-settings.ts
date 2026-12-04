import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

import { getAuth, hasBetterAuthConfig } from "@/lib/auth";
import { getActiveOrganizationId } from "@/lib/auth-session";
import { sealSecret } from "@/server/ai/secret-box";
import {
  clearSerpSettings,
  getSerpSettings,
  saveSerpSettings,
} from "@/server/serp/serp-settings";

async function workspace(request: Request): Promise<string | null> {
  if (!hasBetterAuthConfig()) return null;
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session?.user) return null;
  return getActiveOrganizationId(session);
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

function looksLikeDataforseoKey(value: string): boolean {
  try {
    return Buffer.from(value, "base64").toString("utf8").includes(":");
  } catch {
    return false;
  }
}

export const Route = createFileRoute("/api/serp-settings")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const organizationId = await workspace(request);
        if (!organizationId) return json({ error: "unauthenticated" }, 401);
        return json(await getSerpSettings(organizationId));
      },
      POST: async ({ request }) => {
        const organizationId = await workspace(request);
        if (!organizationId) return json({ error: "unauthenticated" }, 401);

        const body = (await request.json().catch(() => null)) as
          | { apiKey?: string; remove?: boolean }
          | null;
        if (!body) return json({ error: "invalid body" }, 400);

        if (body.remove) {
          await clearSerpSettings(organizationId);
          return json(await getSerpSettings(organizationId));
        }

        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        if (apiKey.length < 20 || apiKey.length > 400 || !looksLikeDataforseoKey(apiKey)) {
          return json(
            { error: "Paste the DataForSEO API key (base64 of login:password)." },
            400,
          );
        }

        const secret = (env as unknown as Record<string, string | undefined>)
          .BETTER_AUTH_SECRET;
        if (!secret || secret.length < 16) {
          return json({ error: "Server cannot store keys right now." }, 503);
        }

        await saveSerpSettings(organizationId, await sealSecret(apiKey, secret));
        return json(await getSerpSettings(organizationId));
      },
    },
  },
});
