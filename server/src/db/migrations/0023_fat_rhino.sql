CREATE TYPE "public"."kingdom_commander_skill_slot" AS ENUM('native', 'secondary');--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" DROP CONSTRAINT "kingdom_commander_skills_commander_skill_id_commander_skills_id_fk";
--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" ADD COLUMN "skill_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" ADD COLUMN "slot_type" "kingdom_commander_skill_slot" NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" ADD CONSTRAINT "kingdom_commander_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" DROP COLUMN "commander_skill_id";