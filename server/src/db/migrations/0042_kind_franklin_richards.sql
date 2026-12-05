CREATE TYPE "public"."faction" AS ENUM('akros', 'green_tide', 'vorgheim');--> statement-breakpoint
ALTER TABLE "kingdoms" ADD COLUMN "faction" "faction" DEFAULT 'akros' NOT NULL;