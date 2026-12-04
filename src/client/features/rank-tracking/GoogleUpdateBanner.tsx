import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";

import { AppBanner } from "@/client/layout/AppBanner";

interface LandscapeStatus {
  event: {
    title: string;
    summary: string | null;
    url: string | null;
    createdAt: string;
  } | null;
}

async function loadStatus(): Promise<LandscapeStatus> {
  const response = await fetch("/api/search-landscape/status", {
    credentials: "same-origin",
  });
  if (!response.ok) return { event: null };
  return (await response.json()) as LandscapeStatus;
}

/**
 * Shown while Google has announced or recently shipped a ranking update. It
 * sets expectations: rankings can move, and a move is verified before we alert.
 */
export function GoogleUpdateBanner() {
  const status = useQuery({
    queryKey: ["landscapeStatus"],
    queryFn: loadStatus,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });

  const event = status.data?.event;
  if (!event) return null;

  const date = new Date(event.createdAt).toLocaleDateString("en-GB", {
    dateStyle: "medium",
  });

  return (
    <AppBanner variant="info" icon={<Info className="size-4 shrink-0" />}>
      Google changed its search documentation or announced a ranking update on {date}.
      Rankings can move during the rollout, and we verify a move before alerting you.{" "}
      <a
        href={event.url ?? "https://status.search.google.com/"}
        target="_blank"
        rel="noreferrer"
        className="font-medium text-primary underline-offset-4 hover:underline"
      >
        Google status
      </a>
    </AppBanner>
  );
}
