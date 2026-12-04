import { useEffect, useState } from "react";

import { SectionHeader } from "@/client/components/PageHeader";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";

interface View {
  configured: boolean;
  provider: "dataforseo";
  updatedAt: string | null;
}

/**
 * Bring-your-own DataForSEO key. Rank checks then bill the customer's own
 * DataForSEO account instead of the workspace pool.
 */
export function SerpProviderSettings() {
  const [view, setView] = useState<View | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const response = await fetch("/api/serp-settings", { credentials: "same-origin" });
    if (!response.ok) return;
    setView((await response.json()) as View);
  }

  useEffect(() => {
    void load();
  }, []);

  async function save(remove = false) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/serp-settings", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(remove ? { remove: true } : {}),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setMessage(data.error ?? "Could not save.");
        return;
      }
      setApiKey("");
      setMessage(remove ? "Key removed." : "Saved.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!view) return null;

  return (
    <section className="space-y-3">
      <SectionHeader title="Rank data provider" />
      <p className="max-w-2xl text-sm text-muted-foreground">
        Heavy rank tracking can use your own DataForSEO account. Paste the API key
        (base64 of login:password). It is encrypted at rest and only used for rank checks.
        Without it, checks use the workspace key.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-72 flex-1 space-y-1 text-sm">
          <span>DataForSEO API key</span>
          <Input
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={view.configured ? "Saved. Leave blank to keep it." : "base64 login:password"}
          />
        </label>
        <Button type="button" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving..." : "Save"}
        </Button>
        {view.configured ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void save(true)}
          >
            Remove key
          </Button>
        ) : null}
      </div>

      <p className="text-xs text-muted-foreground">
        {view.configured
          ? "Rank checks bill your DataForSEO account."
          : "Rank checks currently use the workspace DataForSEO key."}
        {message ? ` ${message}` : ""}
      </p>
    </section>
  );
}
