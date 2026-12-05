DROP INDEX "buildings_kingdom_type_idx";--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "x" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "y" integer NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "buildings_kingdom_tile_idx" ON "buildings" USING btree ("kingdom_id","x","y");