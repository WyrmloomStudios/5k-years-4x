CREATE TYPE "public"."alliance_request_kind" AS ENUM('invite', 'application');--> statement-breakpoint
CREATE TYPE "public"."alliance_request_status" AS ENUM('pending', 'accepted', 'declined');--> statement-breakpoint
CREATE TABLE "alliance_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"alliance_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"kind" "alliance_request_kind" NOT NULL,
	"status" "alliance_request_status" DEFAULT 'pending' NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"created_by_player_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"resolved_at" timestamp,
	"resolved_by_player_id" uuid
);
--> statement-breakpoint
ALTER TABLE "alliance_requests" ADD CONSTRAINT "alliance_requests_alliance_id_alliances_id_fk" FOREIGN KEY ("alliance_id") REFERENCES "public"."alliances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliance_requests" ADD CONSTRAINT "alliance_requests_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliance_requests" ADD CONSTRAINT "alliance_requests_created_by_player_id_players_id_fk" FOREIGN KEY ("created_by_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliance_requests" ADD CONSTRAINT "alliance_requests_resolved_by_player_id_players_id_fk" FOREIGN KEY ("resolved_by_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alliance_requests_pending_idx" ON "alliance_requests" USING btree ("alliance_id","player_id","kind") WHERE "alliance_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "alliance_requests_alliance_idx" ON "alliance_requests" USING btree ("alliance_id","kind","status");--> statement-breakpoint
CREATE INDEX "alliance_requests_player_idx" ON "alliance_requests" USING btree ("player_id","status");