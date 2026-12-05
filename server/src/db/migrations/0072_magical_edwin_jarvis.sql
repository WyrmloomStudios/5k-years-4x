DELETE FROM "kingdom_commanders" kc
USING (
  SELECT "id", row_number() OVER (
    PARTITION BY "kingdom_id", "commander_id"
    ORDER BY "level" DESC, "experience" DESC, "star_count" DESC, "id"
  ) AS rn
  FROM "kingdom_commanders"
) ranked
WHERE kc."id" = ranked."id" AND ranked.rn > 1;--> statement-breakpoint
DELETE FROM "kingdom_commander_skills" s
USING (
  SELECT "id", row_number() OVER (
    PARTITION BY "kingdom_commander_id", "slot_type", "slot_number" ORDER BY "id"
  ) AS rn
  FROM "kingdom_commander_skills"
) ranked
WHERE s."id" = ranked."id" AND ranked.rn > 1;--> statement-breakpoint
DELETE FROM "kingdom_commander_skills" s
USING (
  SELECT "id", row_number() OVER (
    PARTITION BY "kingdom_commander_id", "skill_id" ORDER BY "id"
  ) AS rn
  FROM "kingdom_commander_skills"
) ranked
WHERE s."id" = ranked."id" AND ranked.rn > 1;--> statement-breakpoint
CREATE UNIQUE INDEX "kingdom_commander_skills_slot_idx" ON "kingdom_commander_skills" USING btree ("kingdom_commander_id","slot_type","slot_number");--> statement-breakpoint
CREATE UNIQUE INDEX "kingdom_commander_skills_skill_idx" ON "kingdom_commander_skills" USING btree ("kingdom_commander_id","skill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kingdom_commanders_kingdom_commander_idx" ON "kingdom_commanders" USING btree ("kingdom_id","commander_id");