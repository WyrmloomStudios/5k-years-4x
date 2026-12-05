ALTER TYPE "public"."equipment_slot" ADD VALUE 'arrows';--> statement-breakpoint
ALTER TYPE "public"."equipment_slot" ADD VALUE 'bolts';--> statement-breakpoint
ALTER TABLE "kingdom_commander_equipment" ADD COLUMN "quantity" integer DEFAULT 1 NOT NULL;