ALTER TABLE "kingdoms" ALTER COLUMN "faction" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "kingdoms" ALTER COLUMN "faction" SET DEFAULT 'orc'::text;--> statement-breakpoint
DROP TYPE "public"."faction";--> statement-breakpoint
CREATE TYPE "public"."faction" AS ENUM('orc', 'human', 'dwarf');--> statement-breakpoint
ALTER TABLE "kingdoms" ALTER COLUMN "faction" SET DEFAULT 'orc'::"public"."faction";--> statement-breakpoint
ALTER TABLE "kingdoms" ALTER COLUMN "faction" SET DATA TYPE "public"."faction" USING "faction"::"public"."faction";--> statement-breakpoint
DROP INDEX "troops_type_idx";--> statement-breakpoint
ALTER TABLE "troops" ADD COLUMN "faction" "faction" DEFAULT 'orc' NOT NULL;--> statement-breakpoint
ALTER TABLE "troops" ALTER COLUMN "faction" DROP DEFAULT;--> statement-breakpoint
CREATE UNIQUE INDEX "troops_faction_type_idx" ON "troops" USING btree ("faction","type");
