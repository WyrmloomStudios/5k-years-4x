ALTER TABLE "mail" ALTER COLUMN "category" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "mail" ALTER COLUMN "category" SET DEFAULT 'system'::text;--> statement-breakpoint
DROP TYPE "public"."mail_category";--> statement-breakpoint
CREATE TYPE "public"."mail_category" AS ENUM('war', 'alliance', 'diplomacy', 'kingdom', 'trade', 'system');--> statement-breakpoint
ALTER TABLE "mail" ALTER COLUMN "category" SET DEFAULT 'system'::"public"."mail_category";--> statement-breakpoint
ALTER TABLE "mail" ALTER COLUMN "category" SET DATA TYPE "public"."mail_category" USING "category"::"public"."mail_category";