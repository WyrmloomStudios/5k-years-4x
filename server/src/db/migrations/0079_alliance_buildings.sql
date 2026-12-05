CREATE TYPE "public"."alliance_building_status" AS ENUM('constructing', 'built');--> statement-breakpoint
CREATE TYPE "public"."alliance_building_type" AS ENUM('flag');--> statement-breakpoint
ALTER TYPE "public"."march_status" ADD VALUE 'garrisoned';--> statement-breakpoint
ALTER TYPE "public"."march_type" ADD VALUE 'build';--> statement-breakpoint
CREATE TABLE "alliance_buildings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"alliance_id" uuid NOT NULL,
	"type" "alliance_building_type" NOT NULL,
	"status" "alliance_building_status" DEFAULT 'constructing' NOT NULL,
	"map_x" integer NOT NULL,
	"map_y" integer NOT NULL,
	"radius" real DEFAULT 1 NOT NULL,
	"placed_by_player_id" uuid,
	"work_required" real NOT NULL,
	"work_done" real DEFAULT 0 NOT NULL,
	"work_accrued_at" timestamp DEFAULT now() NOT NULL,
	"garrison_troops" integer DEFAULT 0 NOT NULL,
	"garrison_marches" integer DEFAULT 0 NOT NULL,
	"completes_at" timestamp,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marches" DROP CONSTRAINT "marches_target_exclusive";--> statement-breakpoint
ALTER TABLE "alliance_ranks" ADD COLUMN "can_build" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "target_alliance_building_id" uuid;--> statement-breakpoint
ALTER TABLE "alliance_buildings" ADD CONSTRAINT "alliance_buildings_alliance_id_alliances_id_fk" FOREIGN KEY ("alliance_id") REFERENCES "public"."alliances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliance_buildings" ADD CONSTRAINT "alliance_buildings_placed_by_player_id_players_id_fk" FOREIGN KEY ("placed_by_player_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alliance_buildings_coords_idx" ON "alliance_buildings" USING btree ("map_x","map_y");--> statement-breakpoint
CREATE INDEX "alliance_buildings_alliance_idx" ON "alliance_buildings" USING btree ("alliance_id");--> statement-breakpoint
CREATE INDEX "alliance_buildings_status_idx" ON "alliance_buildings" USING btree ("status");--> statement-breakpoint
CREATE INDEX "alliance_buildings_completes_idx" ON "alliance_buildings" USING btree ("completes_at");--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_target_alliance_building_id_alliance_buildings_id_fk" FOREIGN KEY ("target_alliance_building_id") REFERENCES "public"."alliance_buildings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marches_target_alliance_building_idx" ON "marches" USING btree ("target_alliance_building_id");--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_target_exclusive" CHECK (("marches"."target_kingdom_id" IS NULL OR "marches"."target_npc_id" IS NULL)
        AND ("marches"."target_kingdom_id" IS NULL OR "marches"."target_node_id" IS NULL)
        AND ("marches"."target_npc_id" IS NULL OR "marches"."target_node_id" IS NULL)
        AND ("marches"."target_alliance_building_id" IS NULL OR ("marches"."target_kingdom_id" IS NULL AND "marches"."target_npc_id" IS NULL AND "marches"."target_node_id" IS NULL)));--> statement-breakpoint
UPDATE "alliance_ranks" SET "can_build" = true WHERE "rank" IN ('r4', 'chancellor', 'warlord', 'diplomat', 'marshal', 'leader');
