ALTER TABLE "commanders" ADD COLUMN "hit_chance" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "evasion_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "block_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "crit_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "crit_damage" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" DROP COLUMN "hit_chance";--> statement-breakpoint
ALTER TABLE "troop_stats" DROP COLUMN "evasion_chance";--> statement-breakpoint
ALTER TABLE "troop_stats" DROP COLUMN "block_chance";--> statement-breakpoint
ALTER TABLE "troop_stats" DROP COLUMN "crit_chance";--> statement-breakpoint
ALTER TABLE "troop_stats" DROP COLUMN "crit_damage";