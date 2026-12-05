CREATE TYPE "public"."march_stance" AS ENUM('normal', 'blockade');--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "stance" "march_stance" DEFAULT 'normal' NOT NULL;