import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";

import { googleConnectionOptions, googleProviders } from "@/client/features/integrations/googleProviders";

/**
 * Search Console is the only source of Google's own data. It is optional, but
 * without it we can only grade a rank by what the SERP provider returned.
 */
export function GscVerificationNudge({ projectId }: { projectId: string }) {
  const connection = useQuery(googleConnectionOptions("gsc", projectId));
  if (!connection.data || connection.data.connected) return null;

  const configured = connection.data.googleOAuthConfigured;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-ink/25 bg-brand-soft px-4 py-3">
      <div className="flex items-start gap-3">
        <Search className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink" aria-hidden />
        <div>
          <p className="text-sm font-medium">Verify rankings with Search Console</p>
          <p className="mt-0.5 max-w-2xl text-xs text-ink/70">
            Google&apos;s own data is the strongest proof a position is real. Connect it and a
            verified move can be trusted immediately; without it we rely on the SERP provider
            alone.
          </p>
        </div>
      </div>
      {configured ? (
        <Link
          to="/p/$projectId/settings/integrations"
          params={{ projectId }}
          className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-on-brand hover:bg-brand-hover"
        >
          Connect Search Console
        </Link>
      ) : (
        <a
          href={googleProviders.gsc.docsUrl}
          target="_blank"
          rel="noreferrer"
          className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-on-brand hover:bg-brand-hover"
        >
          Set up Search Console
        </a>
      )}
    </div>
  );
}
