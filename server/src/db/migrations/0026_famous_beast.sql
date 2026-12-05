CREATE TABLE "kingdom_inventory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "march_confirm_key" varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE "npcs" ADD COLUMN "spearmen_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_inventory" ADD CONSTRAINT "kingdom_inventory_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_inventory" ADD CONSTRAINT "kingdom_inventory_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kingdom_inventory_kingdom_idx" ON "kingdom_inventory" USING btree ("kingdom_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kingdom_inventory_kingdom_item_idx" ON "kingdom_inventory" USING btree ("kingdom_id","item_id");