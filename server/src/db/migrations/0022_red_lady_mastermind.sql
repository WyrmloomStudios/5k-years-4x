CREATE TYPE "public"."equipment_slot" AS ENUM('weapon', 'armor', 'helmet', 'boots', 'accessory', 'banner');--> statement-breakpoint
CREATE TYPE "public"."item_type" AS ENUM('equipment', 'consumable', 'material', 'currency', 'medal');--> statement-breakpoint
CREATE TYPE "public"."message_channel" AS ENUM('alliance', 'kingdom', 'player', 'group');--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sender_id" uuid NOT NULL,
	"sent_to_channel" "message_channel" NOT NULL,
	"sent_to_id" uuid,
	"sent_to_alliance_id" uuid,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"flagged_at" timestamp,
	"flagged_by" uuid,
	"deleted_at" timestamp,
	"deleted_by" uuid,
	"reply_to_id" uuid,
	"ip_hash" varchar(64),
	"is_system_message" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(64) NOT NULL,
	"name" varchar(64) NOT NULL,
	"description" text,
	"icon_key" varchar(255) NOT NULL,
	"type" "item_type" NOT NULL,
	"equipment_slot" "equipment_slot",
	"rarity" "rarity" DEFAULT 'common' NOT NULL,
	"stack_size" integer DEFAULT 1 NOT NULL,
	"value" integer DEFAULT 0 NOT NULL,
	"stat_modifiers" jsonb,
	"effect" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kingdom_commanders" ADD COLUMN "star_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_players_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sent_to_id_players_id_fk" FOREIGN KEY ("sent_to_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sent_to_alliance_id_alliances_id_fk" FOREIGN KEY ("sent_to_alliance_id") REFERENCES "public"."alliances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_flagged_by_players_id_fk" FOREIGN KEY ("flagged_by") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_deleted_by_players_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_id_messages_id_fk" FOREIGN KEY ("reply_to_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "items_key_idx" ON "items" USING btree ("key");--> statement-breakpoint
CREATE INDEX "items_type_idx" ON "items" USING btree ("type");