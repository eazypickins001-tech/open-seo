CREATE TABLE "organization_ai_settings" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"key_ciphertext" text,
	"research_model" text,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
