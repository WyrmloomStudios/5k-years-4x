CREATE TABLE "crafting_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_id" uuid NOT NULL,
	"recipe_key" varchar(64) NOT NULL,
	"times" integer NOT NULL,
	"output_item_id" uuid NOT NULL,
	"output_quantity" integer NOT NULL,
	"inputs" jsonb NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finishes_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "crafting_jobs" ADD CONSTRAINT "crafting_jobs_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crafting_jobs" ADD CONSTRAINT "crafting_jobs_output_item_id_items_id_fk" FOREIGN KEY ("output_item_id") REFERENCES "public"."items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "crafting_jobs_kingdom_idx" ON "crafting_jobs" USING btree ("kingdom_id");--> statement-breakpoint
CREATE INDEX "crafting_jobs_finish_idx" ON "crafting_jobs" USING btree ("finishes_at");