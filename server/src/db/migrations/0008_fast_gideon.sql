ALTER TABLE "marches" ADD COLUMN "standoff_radius" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "npc_definitions" ADD COLUMN "standoff_radius" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "npcs" ADD COLUMN "standoff_radius" real DEFAULT 1 NOT NULL;