CREATE TABLE "kingdom_commander_equipment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_commander_id" uuid NOT NULL,
	"slot" "equipment_slot" NOT NULL,
	"item_id" uuid NOT NULL,
	"equipped_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "required_level" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "attributes" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "equip_effects" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_commander_equipment" ADD CONSTRAINT "kingdom_commander_equipment_kingdom_commander_id_kingdom_commanders_id_fk" FOREIGN KEY ("kingdom_commander_id") REFERENCES "public"."kingdom_commanders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_commander_equipment" ADD CONSTRAINT "kingdom_commander_equipment_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kingdom_commander_equipment_slot_idx" ON "kingdom_commander_equipment" USING btree ("kingdom_commander_id","slot");--> statement-breakpoint
ALTER TABLE "items" DROP COLUMN "stat_modifiers";