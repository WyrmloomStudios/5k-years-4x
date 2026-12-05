CREATE TABLE "kingdom_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_id" uuid NOT NULL,
	"kills" integer DEFAULT 0 NOT NULL,
	"wounded_given" integer DEFAULT 0 NOT NULL,
	"wounded_received" integer DEFAULT 0 NOT NULL,
	"deaths" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kingdom_stats" ADD CONSTRAINT "kingdom_stats_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kingdom_stats_kingdom_idx" ON "kingdom_stats" USING btree ("kingdom_id");--> statement-breakpoint
ALTER TABLE "kingdoms" DROP COLUMN "kills";--> statement-breakpoint
ALTER TABLE "kingdoms" DROP COLUMN "deaths";