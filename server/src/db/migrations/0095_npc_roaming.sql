ALTER TABLE "npc_definitions" ADD COLUMN "roams" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "npc_definitions" ADD COLUMN "roam_radius" integer DEFAULT 4 NOT NULL;--> statement-breakpoint
ALTER TABLE "npc_definitions" ADD COLUMN "roam_speed" real DEFAULT 0.6 NOT NULL;--> statement-breakpoint
UPDATE "npc_definitions" SET "roams" = true WHERE "type" IN ('barbarian_horde', 'warlord');
