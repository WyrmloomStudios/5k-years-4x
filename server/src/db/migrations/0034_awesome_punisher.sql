CREATE TYPE "public"."mail_category" AS ENUM('system', 'personal', 'alliance', 'report', 'war', 'event');--> statement-breakpoint
CREATE TABLE "mail" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "mail_category" DEFAULT 'system' NOT NULL,
	"sender_id" uuid,
	"sender_name" varchar(64),
	"recipient_id" uuid NOT NULL,
	"subject" varchar(128) NOT NULL,
	"body" text,
	"payload" jsonb,
	"read_at" timestamp,
	"claimed_at" timestamp,
	"has_attachments" boolean DEFAULT false NOT NULL,
	"flagged_at" timestamp,
	"flagged_by" uuid,
	"deleted_at" timestamp,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mail_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "mail_attachments_quantity_check" CHECK ("mail_attachments"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "mail" ADD CONSTRAINT "mail_sender_id_players_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail" ADD CONSTRAINT "mail_recipient_id_players_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail" ADD CONSTRAINT "mail_flagged_by_players_id_fk" FOREIGN KEY ("flagged_by") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_attachments" ADD CONSTRAINT "mail_attachments_mail_id_mail_id_fk" FOREIGN KEY ("mail_id") REFERENCES "public"."mail"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_attachments" ADD CONSTRAINT "mail_attachments_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_recipient_idx" ON "mail" USING btree ("recipient_id","created_at");--> statement-breakpoint
CREATE INDEX "mail_recipient_category_idx" ON "mail" USING btree ("recipient_id","category");--> statement-breakpoint
CREATE INDEX "mail_expires_idx" ON "mail" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "mail_attachments_mail_idx" ON "mail_attachments" USING btree ("mail_id");