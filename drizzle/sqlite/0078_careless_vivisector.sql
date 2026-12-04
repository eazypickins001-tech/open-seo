CREATE TABLE `organization_serp_settings` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`provider` text DEFAULT 'dataforseo' NOT NULL,
	`key_ciphertext` text,
	`updated_at` text NOT NULL
);
