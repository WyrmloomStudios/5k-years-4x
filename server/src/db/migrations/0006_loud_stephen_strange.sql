ALTER TABLE "kingdoms" ADD COLUMN "total_power" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdoms" ADD COLUMN "kills" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdoms" ADD COLUMN "deaths" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "wood_cost" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "stone_cost" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "gold_cost" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "food_cost" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "training_seconds" integer NOT NULL;