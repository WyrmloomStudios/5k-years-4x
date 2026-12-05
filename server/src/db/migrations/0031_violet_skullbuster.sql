CREATE TABLE "item_use_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kingdom_id" uuid NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "item_use_requests" ADD CONSTRAINT "item_use_requests_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;