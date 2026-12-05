ALTER TABLE "marches" ADD COLUMN "follow_march_id" uuid;--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_follow_march_id_marches_id_fk" FOREIGN KEY ("follow_march_id") REFERENCES "public"."marches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marches_follow_idx" ON "marches" USING btree ("follow_march_id");