ALTER TABLE "marches" ADD COLUMN "pace_multiplier" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "paced_leg_departed_at" timestamp;