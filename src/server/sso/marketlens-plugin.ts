import { env } from "cloudflare:workers";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * Single sign-on from MarketLens.
 *
 * MarketLens mints a short-lived HMAC token for the signed-in address and opens
 * /marketlens-sso?token=..., which posts it here. Same mechanism as the Stripe
 * Projects login: verify, resolve or create the account, create a session, set
 * the cookie.
 *
 * Account creation is safe here because reaching this code requires a valid
 * token, and MarketLens only mints one after the person proved control of the
 * address with a magic link. One email, one account: an existing address is
 * never duplicated.
 */

interface SsoPayload {
  email: string;
  /** Unix seconds. */
  exp: number;
}

const TOKEN_TTL_SECONDS = 120;

function secret(): string | null {
  const value = (env as unknown as Record<string, string | undefined>)
    .MARKETLENS_SSO_SECRET;
  return value && value.length >= 32 ? value : null;
}

export function verifySsoToken(
  token: string,
  key: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): SsoPayload | null {
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = createHmac("sha256", key).update(body).digest("hex");
  const given = Buffer.from(signature, "utf8");
  const want = Buffer.from(expected, "utf8");
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;

  let payload: SsoPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SsoPayload;
  } catch {
    return null;
  }

  if (typeof payload.email !== "string" || typeof payload.exp !== "number") return null;
  if (payload.exp + TOKEN_TTL_SECONDS < nowSeconds) return null;

  return payload;
}

export function marketlensSsoPlugin() {
  return {
    id: "marketlens-sso",
    endpoints: {
      marketlensSso: createAuthEndpoint(
        "/marketlens/sso",
        { method: "POST", body: z.object({ token: z.string().min(1) }) },
        async (ctx) => {
          const key = secret();
          if (!key) {
            throw new APIError("BAD_REQUEST", { message: "Single sign-on is not configured." });
          }

          const payload = verifySsoToken(ctx.body.token, key);
          if (!payload) {
            throw new APIError("BAD_REQUEST", { message: "This sign-in link has expired." });
          }

          const { internalAdapter } = ctx.context;
          const email = payload.email.toLowerCase();
          const existing = await internalAdapter.findUserByEmail(email);

          const user =
            existing?.user ??
            (await internalAdapter.createUser({
              email,
              name: email.split("@")[0] || "RankLens user",
              // The token can only exist because MarketLens verified the
              // address with a magic link, so there is nothing left to prove.
              emailVerified: true,
            }));

          const session = await internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });

          return ctx.json({ path: "/", created: !existing?.user });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
