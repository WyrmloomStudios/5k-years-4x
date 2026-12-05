ALTER TABLE "marches" ADD COLUMN "gather_started_at" timestamp;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "gather_ends_at" timestamp;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "gather_rate_per_hour" real;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "gather_target" integer;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "cargo_resource" varchar(16);--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "cargo_amount" integer DEFAULT 0 NOT NULL;