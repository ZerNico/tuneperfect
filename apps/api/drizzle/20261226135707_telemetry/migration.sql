CREATE TABLE "daily_counts" (
	"day" date,
	"event" text,
	"value" text,
	"version" text,
	"count" integer NOT NULL,
	CONSTRAINT "daily_counts_pkey" PRIMARY KEY("day","event","value","version")
);
--> statement-breakpoint
CREATE TABLE "download_totals" (
	"version" text,
	"system" text,
	"total" integer NOT NULL,
	CONSTRAINT "download_totals_pkey" PRIMARY KEY("version","system")
);
--> statement-breakpoint
CREATE TABLE "error_daily_counts" (
	"group_id" uuid,
	"day" date,
	"version" text,
	"system" text,
	"count" integer NOT NULL,
	CONSTRAINT "error_daily_counts_pkey" PRIMARY KEY("group_id","day","version","system")
);
--> statement-breakpoint
CREATE TABLE "error_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"fingerprint" text NOT NULL UNIQUE,
	"source" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"message" text NOT NULL,
	"stack" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"fixed_after" text,
	"last_seen_at" timestamp NOT NULL,
	"returned_at" timestamp,
	"notified_at" timestamp,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "releases" (
	"version" text PRIMARY KEY,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
CREATE INDEX "error_groups_last_seen_at_index" ON "error_groups" ("last_seen_at");--> statement-breakpoint
ALTER TABLE "error_daily_counts" ADD CONSTRAINT "error_daily_counts_group_id_error_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "error_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;