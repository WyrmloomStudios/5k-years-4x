CREATE TYPE "public"."npc_classification" AS ENUM('normal', 'elite', 'rare', 'rare_elite', 'boss');--> statement-breakpoint
CREATE TABLE "npc_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(64) NOT NULL,
	"name" varchar(64) NOT NULL,
	"description" text,
	"type" "npc_type" NOT NULL,
	"classification" "npc_classification" DEFAULT 'normal' NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"spawn_weight" integer DEFAULT 100 NOT NULL,
	"tier_min" integer DEFAULT 1 NOT NULL,
	"tier_max" integer DEFAULT 1 NOT NULL,
	"infantry_count" integer DEFAULT 0 NOT NULL,
	"cavalry_count" integer DEFAULT 0 NOT NULL,
	"archer_count" integer DEFAULT 0 NOT NULL,
	"siege_count" integer DEFAULT 0 NOT NULL,
	"loot_multiplier" real DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "npcs" ADD COLUMN "npc_definition_id" uuid NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "npc_definitions_key_idx" ON "npc_definitions" USING btree ("key");--> statement-breakpoint
CREATE INDEX "npc_definitions_type_idx" ON "npc_definitions" USING btree ("type");--> statement-breakpoint
CREATE INDEX "npc_definitions_classification_idx" ON "npc_definitions" USING btree ("classification");--> statement-breakpoint
CREATE INDEX "npc_definitions_enabled_idx" ON "npc_definitions" USING btree ("enabled");--> statement-breakpoint
ALTER TABLE "npcs" ADD CONSTRAINT "npcs_npc_definition_id_npc_definitions_id_fk" FOREIGN KEY ("npc_definition_id") REFERENCES "public"."npc_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "npcs_definition_idx" ON "npcs" USING btree ("npc_definition_id");