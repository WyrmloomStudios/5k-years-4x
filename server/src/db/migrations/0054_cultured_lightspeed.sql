ALTER TYPE "public"."kingdom_commander_skill_slot" ADD VALUE 'custom';--> statement-breakpoint
ALTER TABLE "commander_skills" ADD COLUMN "slot_type" "kingdom_commander_skill_slot" NOT NULL;