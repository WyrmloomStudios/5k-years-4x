ALTER TABLE "commanders" ALTER COLUMN "type" SET DATA TYPE "public"."troop_type"[] USING "type"::text::"public"."troop_type"[];
