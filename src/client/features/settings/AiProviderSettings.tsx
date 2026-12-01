import { useEffect, useState } from "react";

import { SectionHeader } from "@/client/components/PageHeader";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";

interface SettingsView {
  configured: boolean;
  researchModel: string | null;
  updatedAt: string | null;
}

/**
 * Bring-your-own OpenRouter key for AI visibility research. The key is sealed
 * server-side and never returned. SAM still uses the workspace key.
 */
export function AiProviderSettings() {
  const [view, setView] = useState<SettingsView | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const response = await fetch("/api/ai-settings", { credentials: "same-origin" });
    if (!response.ok) return;
    const data = (await response.json()) as SettingsView;
    setView(data);
    setModel(data.researchModel ?? "");
  }

  useEffect(() => {
    void load();
  }, []);

  async function save(remove = false) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/ai-settings", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          researchModel: model.trim() || null,
          ...(remove ? { remove: true } : {}),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        configured?: boolean;
      };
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
      <SectionHeader title="AI provider (OpenRouter)" />
      <p className="max-w-2xl text-sm text-muted-foreground">
        Add your own OpenRouter key so prompt research bills your account instead of the
        workspace. The key is encrypted at rest and never shown again. SAM, the in-app agent,
        still uses the workspace key.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span>OpenRouter API key</span>
          <Input
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={view.configured ? "Saved. Leave blank to keep it." : "sk-or-v1-..."}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>Research model</span>
          <Input
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder="google/gemini-2.5-flash-lite"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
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
        <span className="text-xs text-muted-foreground">
          {view.configured
            ? "Using your key for research."
            : "Research uses the workspace key until you add one."}
        </span>
        {message ? <span className="text-xs">{message}</span> : null}
      </div>
    </section>
  );
}
