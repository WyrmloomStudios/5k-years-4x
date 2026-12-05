DROP INDEX "buildings_kingdom_tile_idx";--> statement-breakpoint
ALTER TABLE "buildings" ALTER COLUMN "x" SET DATA TYPE real;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "z" real NOT NULL;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "rotation" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "buildings" DROP COLUMN "y";