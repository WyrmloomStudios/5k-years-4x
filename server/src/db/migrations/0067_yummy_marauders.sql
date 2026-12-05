CREATE TYPE "public"."heraldry_layer" AS ENUM('trim', 'background', 'emblem');--> statement-breakpoint
CREATE TABLE "heraldry_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(64) NOT NULL,
	"name" varchar(64) NOT NULL,
	"layer" "heraldry_layer" NOT NULL,
	"sprite_key" varchar(255) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "heraldry_options_key_idx" ON "heraldry_options" USING btree ("key");--> statement-breakpoint
CREATE INDEX "heraldry_options_layer_idx" ON "heraldry_options" USING btree ("layer","sort_order");