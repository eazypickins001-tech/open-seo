CREATE TABLE `search_landscape_events` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`url` text,
	`notice_days` integer,
	`starts_at` text,
	`ends_at` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `search_landscape_sources` (
	`source` text PRIMARY KEY NOT NULL,
	`content_hash` text NOT NULL,
	`checked_at` text NOT NULL,
	`last_changed_at` text
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_organization_ai_settings` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`key_ciphertext` text,
	`research_model` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_organization_ai_settings`("organization_id", "key_ciphertext", "research_model", "updated_at") SELECT "organization_id", "key_ciphertext", "research_model", "updated_at" FROM `organization_ai_settings`;--> statement-breakpoint
DROP TABLE `organization_ai_settings`;--> statement-breakpoint
ALTER TABLE `__new_organization_ai_settings` RENAME TO `organization_ai_settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `rank_snapshots` ADD `provider` text DEFAULT 'dataforseo' NOT NULL;--> statement-breakpoint
ALTER TABLE `rank_snapshots` ADD `provider_confidence` text DEFAULT 'C' NOT NULL;--> statement-breakpoint
ALTER TABLE `rank_snapshots` ADD `verification_state` text DEFAULT 'trusted' NOT NULL;--> statement-breakpoint
ALTER TABLE `rank_snapshots` ADD `serp_items` text;--> statement-breakpoint
ALTER TABLE `rank_snapshots` ADD `anomaly_reasons` text;