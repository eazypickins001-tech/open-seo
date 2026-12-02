import { getAuth, hasBetterAuthConfig } from "@/lib/auth";
import { getActiveOrganizationId } from "@/lib/auth-session";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { resolveActiveHostedOrganization } from "@/server/auth/default-hosted-organization";
import { AppError } from "@/server/lib/errors";
import type { EnsuredUserContext } from "./types";

async function requireHostedSession(headers: Headers) {
  if (!hasBetterAuthConfig()) {
    throw new AppError(
      "AUTH_CONFIG_MISSING",
      "Missing Better Auth configuration",
    );
  }

  const session = await getAuth().api.getSession({ headers });

  if (!session?.user?.id || !session.user.email) {
    throw new AppError("UNAUTHENTICATED");
  }

  return session;
}

/** A new workspace should open on something usable, not an empty state. */
async function ensureStarterProject(organizationId: string): Promise<void> {
  const existing = await ProjectRepository.countProjects(organizationId);
  if (existing === 0) {
    // The partial unique index makes this safe if two requests race.
    await ProjectRepository.tryCreateDefaultProject(organizationId);
  }
}

export async function resolveHostedContext(
  headers: Headers,
): Promise<EnsuredUserContext> {
  const session = await requireHostedSession(headers);
  const activeOrganizationId = getActiveOrganizationId(session);

  if (activeOrganizationId) {
    // The session's activeOrganizationId is only a hint (it can outlive a
    // membership: removal, org deletion, cookie cache). The member row is the
    // authorization fact and also carries the caller's role.
    const membership = await AuthRepository.getMembership(
      session.user.id,
      activeOrganizationId,
    );

    if (membership) {
      await ensureStarterProject(activeOrganizationId);
      return {
        userId: session.user.id,
        userEmail: session.user.email,
        emailVerified: session.user.emailVerified ?? false,
        organizationId: activeOrganizationId,
        role: membership.role,
      };
    }
  }

  // No active org, or a stale one: re-resolve from live memberships (creating
  // a default workspace only when the user has none) and repoint the session.
  const authApi = getAuth().api;
  const resolved = await resolveActiveHostedOrganization(
    session.user.id,
    (body) => authApi.createOrganization({ body }),
  );

  await ensureStarterProject(resolved.organizationId);

  await authApi.setActiveOrganization({
    headers,
    body: { organizationId: resolved.organizationId },
  });

  return {
    userId: session.user.id,
    userEmail: session.user.email,
    emailVerified: session.user.emailVerified ?? false,
    organizationId: resolved.organizationId,
    role: resolved.role,
  };
}
