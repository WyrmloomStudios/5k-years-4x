CREATE TYPE "public"."skill_target_type" AS ENUM('single', 'area', 'self');--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "target_type" "skill_target_type" DEFAULT 'single' NOT NULL;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "effect_values" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN "base_effect";--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN "scaling_logic";