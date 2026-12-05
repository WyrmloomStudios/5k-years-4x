CREATE TYPE "public"."resource" AS ENUM('food', 'wood', 'stone', 'iron');--> statement-breakpoint
ALTER TYPE "public"."building_type" ADD VALUE 'iron_mine' BEFORE 'gold_vault';--> statement-breakpoint
ALTER TABLE "kingdoms" ADD COLUMN "iron" bigint DEFAULT 500 NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdoms" ADD COLUMN "iron_cap" bigint DEFAULT 10000 NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdoms" ADD COLUMN "iron_per_hour" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "kingdoms_name_idx" ON "kingdoms" USING btree ("name");