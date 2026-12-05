CREATE TABLE "march_troops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"march_id" uuid NOT NULL,
	"troop_id" uuid NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"wounded_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "march_troops" ADD CONSTRAINT "march_troops_march_id_marches_id_fk" FOREIGN KEY ("march_id") REFERENCES "public"."marches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "march_troops" ADD CONSTRAINT "march_troops_troop_id_troops_id_fk" FOREIGN KEY ("troop_id") REFERENCES "public"."troops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "march_troops_march_idx" ON "march_troops" USING btree ("march_id");--> statement-breakpoint
CREATE UNIQUE INDEX "march_troops_march_troop_idx" ON "march_troops" USING btree ("march_id","troop_id");--> statement-breakpoint
ALTER TABLE "marches" DROP COLUMN "infantry_count";--> statement-breakpoint
ALTER TABLE "marches" DROP COLUMN "cavalry_count";--> statement-breakpoint
ALTER TABLE "marches" DROP COLUMN "archer_count";--> statement-breakpoint
ALTER TABLE "marches" DROP COLUMN "siege_count";