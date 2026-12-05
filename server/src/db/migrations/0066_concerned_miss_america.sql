CREATE TYPE "public"."alliance_join_type" AS ENUM('open', 'application', 'invite_only');--> statement-breakpoint
ALTER TABLE "alliances" ADD COLUMN "description" varchar(200) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "alliances" ADD COLUMN "language" "target_language" DEFAULT 'EN-US' NOT NULL;--> statement-breakpoint
ALTER TABLE "alliances" ADD COLUMN "join_type" "alliance_join_type" DEFAULT 'application' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "alliances_name_idx" ON "alliances" USING btree ("name");