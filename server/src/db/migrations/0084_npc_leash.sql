ALTER TABLE "npcs" ADD COLUMN "home_x" integer;--> statement-breakpoint
ALTER TABLE "npcs" ADD COLUMN "home_y" integer;--> statement-breakpoint
UPDATE "npcs" SET "home_x" = "map_x", "home_y" = "map_y";--> statement-breakpoint
ALTER TABLE "npcs" ALTER COLUMN "home_x" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "npcs" ALTER COLUMN "home_y" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "npcs" ADD COLUMN "returning_until" timestamp;
