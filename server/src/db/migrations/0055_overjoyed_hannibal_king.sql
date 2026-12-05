ALTER TABLE "troop_stats" ADD COLUMN "hit_chance" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "evasion_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "block_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "crit_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "crit_damage" real DEFAULT 1 NOT NULL;