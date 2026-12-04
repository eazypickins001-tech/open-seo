/**
 * Deploy the self-hosted RankLens Worker with Wrangler.
 *
 * Alchemy cannot create Workflows on this account, so this script reproduces
 * the resource bindings it manages and deploys the prebuilt Worker directly.
 *
 * Usage:
 *   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/deploy-selfhost.mjs
 *
 * It reads the live Worker settings, writes a generated config, applies any
 * unapplied D1 migrations (Wrangler's migration runner trips on this database's
 * d1_migrations schema), deploys, and deletes the config. The generated config
 * contains BETTER_AUTH_SECRET because it is currently a plain var; keep it out
 * of git and delete it after use.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
const configPath = ".wrangler-selfhost.generated.jsonc";
const database = "open-seo-db-selfhost";

if (!accountId || !token) {
  console.error("Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID first.");
  process.exit(1);
}

const wranglerBin = join(process.cwd(), "node_modules", "wrangler", "bin", "wrangler.js");

const run = (args, options = {}) =>
  execFileSync(process.execPath, [wranglerBin, ...args], {
    stdio: options.capture ? "pipe" : "inherit",
    encoding: "utf8",
  });

async function settings() {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/open-seo-selfhost/settings`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const body = await response.json();
  if (!response.ok || !body.success) {
    throw new Error(`settings request failed: ${response.status}`);
  }
  return body.result;
}

function generatedConfig(result) {
  const vars = {};
  for (const binding of result.bindings) {
    if (binding.type === "plain_text") vars[binding.name] = binding.text;
    if (binding.type === "json" && binding.name === "BETTER_AUTH_SECRET") {
      vars[binding.name] = binding.json;
    }
  }

  return {
    name: "open-seo-selfhost",
    main: "./dist/server/index.js",
    no_bundle: true,
    find_additional_modules: true,
    rules: [{ type: "ESModule", globs: ["**/*.js", "**/*.mjs"] }],
    compatibility_date: result.compatibility_date,
    compatibility_flags: result.compatibility_flags,
    assets: { directory: "./dist/client", binding: "ASSETS" },
    d1_databases: [
      {
        binding: "DB",
        database_name: database,
        database_id: "535669e8-0972-4f76-9691-ff69f110831b",
        migrations_dir: "drizzle/sqlite",
      },
    ],
    kv_namespaces: [
      { binding: "KV", id: "cb645e74a91a4739b8d0ad3062d08e4b" },
      { binding: "OAUTH_KV", id: "c385b6f7f85b4c21bee453b1bd93e37b" },
    ],
    r2_buckets: [{ binding: "R2", bucket_name: "open-seo-r2-selfhost" }],
    durable_objects: { bindings: [{ name: "SAM_CHAT", class_name: "SamChatAgent" }] },
    workflows: [
      {
        name: "rank-check-workflow-selfhost",
        binding: "RANK_CHECK_WORKFLOW",
        class_name: "RankCheckWorkflow",
      },
      {
        name: "ai-visibility-workflow-selfhost",
        binding: "AI_VISIBILITY_WORKFLOW",
        class_name: "AiVisibilityWorkflow",
      },
      {
        name: "local-rank-workflow-selfhost",
        binding: "LOCAL_RANK_WORKFLOW",
        class_name: "LocalRankWorkflow",
      },
      {
        name: "site-audit-workflow-selfhost",
        binding: "SITE_AUDIT_WORKFLOW",
        class_name: "SiteAuditWorkflow",
        script_name: "open-seo-selfhost-audit",
      },
    ],
    services: [{ binding: "AUDIT_ENGINE", service: "open-seo-selfhost-audit" }],
    ratelimits: [
      { name: "MCP_RATE_LIMIT", namespace_id: "1001", simple: { limit: 5000, period: 60 } },
      { name: "AUTH_RATE_LIMIT", namespace_id: "1002", simple: { limit: 20, period: 60 } },
      { name: "SAVE_KEYWORDS_RATE_LIMIT", namespace_id: "1003", simple: { limit: 60, period: 60 } },
      { name: "CSP_REPORT_RATE_LIMIT", namespace_id: "1004", simple: { limit: 30, period: 60 } },
      { name: "EMBED_RATE_LIMIT", namespace_id: "1005", simple: { limit: 60, period: 60 } },
    ],
    vars,
    triggers: { crons: ["*/5 * * * *", "17 3 * * *"] },
    observability: { enabled: true, traces: { enabled: true } },
    placement: { mode: "smart" },
  };
}

function appliedMigrations() {
  const output = run(
    [
      "d1",
      "execute",
      database,
      "--remote",
      "--config",
      configPath,
      "--json",
      "--command",
      "SELECT name FROM d1_migrations",
    ],
    { capture: true },
  );
  const start = output.indexOf("[");
  if (start < 0) return new Set();
  const parsed = JSON.parse(output.slice(start));
  return new Set((parsed[0]?.results ?? []).map((row) => row.name));
}

function applyMigrations() {
  const directory = "drizzle/sqlite";
  const files = readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const applied = appliedMigrations();

  for (const file of files) {
    if (applied.has(file)) continue;
    console.log(`migration ${file}`);
    run([
      "d1",
      "execute",
      database,
      "--remote",
      "--config",
      configPath,
      "--file",
      join(directory, file),
    ]);
    run([
      "d1",
      "execute",
      database,
      "--remote",
      "--config",
      configPath,
      "--command",
      `INSERT INTO d1_migrations (id, name, applied_at) VALUES (lower(hex(randomblob(16))), '${file}', current_timestamp)`,
    ]);
  }
}

async function main() {
  const result = await settings();
  writeFileSync(configPath, JSON.stringify(generatedConfig(result), null, 2));
  try {
    applyMigrations();
    console.log("deploying worker");
    run(["deploy", "--config", configPath]);
    console.log("done");
  } finally {
    if (existsSync(configPath)) unlinkSync(configPath);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
