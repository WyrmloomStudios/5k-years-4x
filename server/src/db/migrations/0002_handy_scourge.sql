CREATE TYPE "public"."npc_status" AS ENUM('idle', 'engaging', 'defeated');--> statement-breakpoint
CREATE TYPE "public"."npc_type" AS ENUM('barbarian_camp', 'barbarian_horde', 'warlord');--> statement-breakpoint
CREATE TABLE "npc_spawn_regions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(64) NOT NULL,
	"min_x" integer NOT NULL,
	"min_y" integer NOT NULL,
	"max_x" integer NOT NULL,
	"max_y" integer NOT NULL,
	"target_density" integer NOT NULL,
	"tier_min" integer NOT NULL,
	"tier_max" integer NOT NULL,
	"last_spawn_tick_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "npcs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "npc_type" NOT NULL,
	"tier" integer NOT NULL,
	"status" "npc_status" DEFAULT 'idle' NOT NULL,
	"spawn_region_id" uuid NOT NULL,
	"map_x" integer NOT NULL,
	"map_y" integer NOT NULL,
	"infantry_count" integer DEFAULT 0 NOT NULL,
	"cavalry_count" integer DEFAULT 0 NOT NULL,
	"archer_count" integer DEFAULT 0 NOT NULL,
	"siege_count" integer DEFAULT 0 NOT NULL,
	"loot_seed" bigint NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"spawned_at" timestamp DEFAULT now() NOT NULL,
	"defeated_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "target_npc_id" uuid;--> statement-breakpoint
ALTER TABLE "npcs" ADD CONSTRAINT "npcs_spawn_region_id_npc_spawn_regions_id_fk" FOREIGN KEY ("spawn_region_id") REFERENCES "public"."npc_spawn_regions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "npcs_coords_idx" ON "npcs" USING btree ("map_x","map_y");--> statement-breakpoint
CREATE INDEX "npcs_status_idx" ON "npcs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "npcs_region_idx" ON "npcs" USING btree ("spawn_region_id");--> statement-breakpoint
CREATE INDEX "npcs_region_status_idx" ON "npcs" USING btree ("spawn_region_id","status");--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_target_npc_id_npcs_id_fk" FOREIGN KEY ("target_npc_id") REFERENCES "public"."npcs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marches_target_npc_idx" ON "marches" USING btree ("target_npc_id");--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_target_exclusive" CHECK (("marches"."target_kingdom_id" IS NULL OR "marches"."target_npc_id" IS NULL));