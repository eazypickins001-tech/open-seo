CREATE TABLE "search_landscape_events" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"url" text,
	"notice_days" integer,
	"starts_at" text,
	"ends_at" text,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_landscape_sources" (
	"source" text PRIMARY KEY NOT NULL,
	"content_hash" text NOT NULL,
	"checked_at" text NOT NULL,
	"last_changed_at" text
);
--> statement-breakpoint
ALTER TABLE "organization_ai_settings" ALTER COLUMN "updated_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "rank_snapshots" ADD COLUMN "provider" text DEFAULT 'dataforseo' NOT NULL;--> statement-breakpoint
ALTER TABLE "rank_snapshots" ADD COLUMN "provider_confidence" text DEFAULT 'C' NOT NULL;--> statement-breakpoint
ALTER TABLE "rank_snapshots" ADD COLUMN "verification_state" text DEFAULT 'trusted' NOT NULL;--> statement-breakpoint
ALTER TABLE "rank_snapshots" ADD COLUMN "serp_items" text;--> statement-breakpoint
ALTER TABLE "rank_snapshots" ADD COLUMN "anomaly_reasons" text;