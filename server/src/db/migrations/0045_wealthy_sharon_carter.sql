ALTER TABLE "messages" ADD COLUMN "source_lang" varchar(8);--> statement-breakpoint
CREATE INDEX "messages_channel_created_idx" ON "messages" USING btree ("sent_to_channel","created_at");--> statement-breakpoint
CREATE INDEX "messages_alliance_created_idx" ON "messages" USING btree ("sent_to_alliance_id","created_at");--> statement-breakpoint
CREATE INDEX "messages_dm_created_idx" ON "messages" USING btree ("sender_id","sent_to_id","created_at");