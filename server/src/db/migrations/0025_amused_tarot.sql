ALTER TABLE "skills" ADD COLUMN "effects" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN "effect_values";