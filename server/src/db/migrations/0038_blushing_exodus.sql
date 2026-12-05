ALTER TABLE "mail" DROP CONSTRAINT "mail_recipient_id_players_id_fk";
--> statement-breakpoint
DROP INDEX "mail_recipient_idx";--> statement-breakpoint
DROP INDEX "mail_recipient_category_idx";--> statement-breakpoint
ALTER TABLE "mail" ADD COLUMN "recipient_kingdom_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "mail" ADD CONSTRAINT "mail_recipient_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("recipient_kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_recipient_idx" ON "mail" USING btree ("recipient_kingdom_id","created_at");--> statement-breakpoint
CREATE INDEX "mail_recipient_category_idx" ON "mail" USING btree ("recipient_kingdom_id","category");--> statement-breakpoint
ALTER TABLE "mail" DROP COLUMN "recipient_id";--> statement-breakpoint
ALTER TABLE "players" DROP COLUMN "power";