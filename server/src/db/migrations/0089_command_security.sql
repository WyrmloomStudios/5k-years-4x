CREATE TYPE "public"."command_outcome" AS ENUM('ok', 'denied', 'rate_limited', 'disabled', 'unknown', 'invalid', 'failed');--> statement-breakpoint
CREATE TYPE "public"."command_source" AS ENUM('chat', 'admin_api', 'dev_api');--> statement-breakpoint
ALTER TYPE "public"."player_role" ADD VALUE 'moderator' BEFORE 'admin';--> statement-breakpoint
ALTER TYPE "public"."player_role" ADD VALUE 'gamemaster' BEFORE 'admin';--> statement-breakpoint
CREATE TABLE "command_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "command_source" NOT NULL,
	"player_id" uuid,
	"actor_name" varchar(64) NOT NULL,
	"actor_role" "player_role",
	"command" varchar(128) NOT NULL,
	"raw" text NOT NULL,
	"target_kingdom_id" uuid,
	"outcome" "command_outcome" NOT NULL,
	"detail" text NOT NULL,
	"ip_address" varchar(64),
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "command_audit" ADD CONSTRAINT "command_audit_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "command_audit_player_idx" ON "command_audit" USING btree ("player_id","created_at");--> statement-breakpoint
CREATE INDEX "command_audit_created_idx" ON "command_audit" USING btree ("created_at");