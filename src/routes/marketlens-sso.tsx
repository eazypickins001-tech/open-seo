import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Spinner } from "@/client/components/ui/spinner";
import { AuthPageCard, AuthPageShell } from "@/client/features/auth/AuthPage";
import { clearLastProjectId } from "@/client/lib/active-project";
import { pageHead } from "@/client/lib/pageHead";
import { authClient } from "@/lib/auth-client";

/**
 * Handoff from MarketLens. The token is short-lived and signed, and this page
 * posts it to /marketlens/sso, which sets the session cookie.
 */

const loginResultSchema = z.object({ path: z.string() });

export const Route = createFileRoute("/marketlens-sso")({
  head: () => pageHead("Signing in"),
  validateSearch: z.object({ token: z.string().optional() }),
  component: MarketLensSsoPage,
});

function MarketLensSsoPage() {
  const { token } = Route.useSearch();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      if (!token) {
        if (!cancelled) setFailed(true);
        return;
      }

      try {
        const result = await authClient.$fetch("/marketlens/sso", {
          method: "POST",
          body: { token },
        });
        const login = loginResultSchema.safeParse(result.data);
        if (cancelled) return;
        if (!login.success) {
          setFailed(true);
          return;
        }
        clearLastProjectId();
        window.location.assign(login.data.path);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <AuthPageShell>
      <AuthPageCard
        title={failed ? "Could not sign you in" : "Signing you in"}
        helperText={
          failed
            ? "RankLens needs an account for this address first. Sign in once, then the MarketLens link will work."
            : "One moment."
        }
      >
        {failed ? null : <Spinner />}
      </AuthPageCard>
    </AuthPageShell>
  );
}
