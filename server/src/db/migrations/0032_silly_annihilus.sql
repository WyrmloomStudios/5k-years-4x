CREATE TYPE "public"."player_role" AS ENUM('player', 'admin');--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "role" "player_role" DEFAULT 'player' NOT NULL;