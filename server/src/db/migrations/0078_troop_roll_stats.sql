ALTER TABLE "commanders" ALTER COLUMN "hit_chance" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "commanders" ALTER COLUMN "crit_damage" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "hit_chance" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "evasion_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "block_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "crit_chance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "troop_stats" ADD COLUMN "crit_damage" real DEFAULT 1.5 NOT NULL;--> statement-breakpoint
UPDATE "commanders" SET "hit_chance" = "hit_chance" - 1, "crit_damage" = "crit_damage" - 1;--> statement-breakpoint
UPDATE "troop_stats" SET "hit_chance" = 1.0, "evasion_chance" = 0.05, "block_chance" = 0.0, "crit_chance" = 0.08, "crit_damage" = 1.5 FROM "troops" WHERE "troops"."troop_stats_id" = "troop_stats"."id" AND "troops"."type" = 'archer';--> statement-breakpoint
UPDATE "troop_stats" SET "hit_chance" = 1.0, "evasion_chance" = 0.1, "block_chance" = 0.02, "crit_chance" = 0.05, "crit_damage" = 1.5 FROM "troops" WHERE "troops"."troop_stats_id" = "troop_stats"."id" AND "troops"."type" = 'cavalry';--> statement-breakpoint
UPDATE "troop_stats" SET "hit_chance" = 1.0, "evasion_chance" = 0.04, "block_chance" = 0.1, "crit_chance" = 0.03, "crit_damage" = 1.5 FROM "troops" WHERE "troops"."troop_stats_id" = "troop_stats"."id" AND "troops"."type" = 'spearmen';--> statement-breakpoint
UPDATE "troop_stats" SET "hit_chance" = 1.0, "evasion_chance" = 0.02, "block_chance" = 0.15, "crit_chance" = 0.02, "crit_damage" = 1.5 FROM "troops" WHERE "troops"."troop_stats_id" = "troop_stats"."id" AND "troops"."type" = 'infantry';--> statement-breakpoint
UPDATE "troop_stats" SET "hit_chance" = 1.0, "evasion_chance" = 0.0, "block_chance" = 0.0, "crit_chance" = 0.02, "crit_damage" = 1.5 FROM "troops" WHERE "troops"."troop_stats_id" = "troop_stats"."id" AND "troops"."type" = 'siege';
