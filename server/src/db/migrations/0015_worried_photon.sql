ALTER TABLE "kingdom_commander_skills" DROP CONSTRAINT "kingdom_commander_skills_skill_id_skills_id_fk";
--> statement-breakpoint
ALTER TABLE "kingdom_troop_skills" DROP CONSTRAINT "kingdom_troop_skills_skill_id_skills_id_fk";
--> statement-breakpoint
ALTER TABLE "commander_skills" ADD COLUMN "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" ADD COLUMN "commander_skill_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" ADD COLUMN "slot_number" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_troop_skills" ADD COLUMN "troop_skill_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_troop_skills" ADD COLUMN "custom_animation_key" varchar(255);--> statement-breakpoint
ALTER TABLE "kingdom_troop_skills" ADD COLUMN "slot_number" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_skills" ADD COLUMN "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" ADD CONSTRAINT "kingdom_commander_skills_commander_skill_id_commander_skills_id_fk" FOREIGN KEY ("commander_skill_id") REFERENCES "public"."commander_skills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_troop_skills" ADD CONSTRAINT "kingdom_troop_skills_troop_skill_id_troop_skills_id_fk" FOREIGN KEY ("troop_skill_id") REFERENCES "public"."troop_skills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commander_skills" DROP COLUMN "slot_number";--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" DROP COLUMN "skill_id";--> statement-breakpoint
ALTER TABLE "kingdom_troop_skills" DROP COLUMN "skill_id";