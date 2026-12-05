DROP INDEX "troops_faction_type_idx";--> statement-breakpoint
ALTER TABLE "troops" ADD COLUMN "tier" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "troops_faction_type_tier_idx" ON "troops" USING btree ("faction","type","tier");