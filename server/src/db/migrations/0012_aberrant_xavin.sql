CREATE TYPE "public"."commander_specialization" AS ENUM('dps', 'tank', 'support', 'healer', 'buff', 'debuff', 'siege', 'hybrid', 'garrison', 'conquest', 'raiding', 'gathering', 'spy', 'slayer');--> statement-breakpoint
CREATE TYPE "public"."rarity" AS ENUM('common', 'uncommon', 'rare', 'epic', 'legendary');--> statement-breakpoint
CREATE TYPE "public"."skill_type" AS ENUM('active', 'passive', 'triggered');--> statement-breakpoint
CREATE TABLE "commander_skills" (
	"commander_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"default_animation_key" varchar(255) NOT NULL,
	"slot_number" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kingdom_commander_skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_commander_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"custom_animation_key" varchar(255),
	"level" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(64) NOT NULL,
	"description" text,
	"type" "skill_type" NOT NULL,
	"rage_requirement" integer DEFAULT 1000 NOT NULL,
	"base_effect" jsonb,
	"icon_key" varchar(255) NOT NULL,
	"description_template" text NOT NULL,
	"scaling_logic" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "icon_key" varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "character_key" varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "specializations" "commander_specialization"[] NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "rarity" "rarity" DEFAULT 'common' NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "march_speed_multiplier" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "commander_skills" ADD CONSTRAINT "commander_skills_commander_id_commanders_id_fk" FOREIGN KEY ("commander_id") REFERENCES "public"."commanders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commander_skills" ADD CONSTRAINT "commander_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" ADD CONSTRAINT "kingdom_commander_skills_kingdom_commander_id_kingdom_commanders_id_fk" FOREIGN KEY ("kingdom_commander_id") REFERENCES "public"."kingdom_commanders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_commander_skills" ADD CONSTRAINT "kingdom_commander_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commanders" DROP COLUMN "health";