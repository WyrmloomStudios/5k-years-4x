CREATE TYPE "public"."node_category" AS ENUM('resource');--> statement-breakpoint
CREATE TYPE "public"."node_status" AS ENUM('active', 'depleted');--> statement-breakpoint
CREATE TABLE "node_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(64) NOT NULL,
	"name" varchar(64) NOT NULL,
	"description" text,
	"model_key" varchar(255) NOT NULL,
	"category" "node_category" NOT NULL,
	"subtype" varchar(32) NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"spawn_weight" integer DEFAULT 100 NOT NULL,
	"tier_min" integer DEFAULT 1 NOT NULL,
	"tier_max" integer DEFAULT 1 NOT NULL,
	"radius" real DEFAULT 1 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "node_spawn_regions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(64) NOT NULL,
	"category" "node_category" NOT NULL,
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
CREATE TABLE "nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "node_category" NOT NULL,
	"subtype" varchar(32) NOT NULL,
	"tier" integer NOT NULL,
	"status" "node_status" DEFAULT 'active' NOT NULL,
	"spawn_region_id" uuid NOT NULL,
	"node_definition_id" uuid NOT NULL,
	"map_x" integer NOT NULL,
	"map_y" integer NOT NULL,
	"radius" real DEFAULT 1 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"spawned_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp,
	"depleted_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_spawn_region_id_node_spawn_regions_id_fk" FOREIGN KEY ("spawn_region_id") REFERENCES "public"."node_spawn_regions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_node_definition_id_node_definitions_id_fk" FOREIGN KEY ("node_definition_id") REFERENCES "public"."node_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "node_definitions_key_idx" ON "node_definitions" USING btree ("key");--> statement-breakpoint
CREATE INDEX "node_definitions_category_idx" ON "node_definitions" USING btree ("category");--> statement-breakpoint
CREATE INDEX "node_definitions_category_subtype_idx" ON "node_definitions" USING btree ("category","subtype");--> statement-breakpoint
CREATE INDEX "node_definitions_enabled_idx" ON "node_definitions" USING btree ("enabled");--> statement-breakpoint
CREATE INDEX "node_spawn_regions_category_idx" ON "node_spawn_regions" USING btree ("category");--> statement-breakpoint
CREATE UNIQUE INDEX "nodes_coords_idx" ON "nodes" USING btree ("map_x","map_y");--> statement-breakpoint
CREATE INDEX "nodes_category_idx" ON "nodes" USING btree ("category");--> statement-breakpoint
CREATE INDEX "nodes_status_idx" ON "nodes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "nodes_region_idx" ON "nodes" USING btree ("spawn_region_id");--> statement-breakpoint
CREATE INDEX "nodes_region_status_idx" ON "nodes" USING btree ("spawn_region_id","status");--> statement-breakpoint
CREATE INDEX "nodes_definition_idx" ON "nodes" USING btree ("node_definition_id");--> statement-breakpoint
CREATE INDEX "nodes_expires_idx" ON "nodes" USING btree ("expires_at");