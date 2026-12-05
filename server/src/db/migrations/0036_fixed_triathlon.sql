ALTER TABLE "players" ADD COLUMN "is_muted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "muted_until" timestamp;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "muted_reason" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "muted_by_player_id" uuid;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "muted_at" timestamp;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "is_banned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "banned_until" timestamp;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "banned_reason" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "banned_by_player_id" uuid;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "banned_at" timestamp;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_muted_by_player_id_players_id_fk" FOREIGN KEY ("muted_by_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_banned_by_player_id_players_id_fk" FOREIGN KEY ("banned_by_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail" DROP COLUMN "subject";