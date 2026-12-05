ALTER TABLE "marches" ADD COLUMN "formation_phase" varchar(16) DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "formation_phase_ends_at" timestamp;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "formation_facing" real DEFAULT 0 NOT NULL;