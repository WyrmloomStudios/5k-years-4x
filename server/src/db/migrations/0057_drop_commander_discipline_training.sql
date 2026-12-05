ALTER TYPE "public"."commander_specialization" ADD VALUE 'control' BEFORE 'slayer';--> statement-breakpoint
ALTER TABLE "commanders" DROP COLUMN "discipline";--> statement-breakpoint
ALTER TABLE "commanders" DROP COLUMN "training";