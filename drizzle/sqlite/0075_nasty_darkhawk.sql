CREATE TABLE `organization_ai_settings` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`key_ciphertext` text,
	`research_model` text,
	`updated_at` integer NOT NULL
);
