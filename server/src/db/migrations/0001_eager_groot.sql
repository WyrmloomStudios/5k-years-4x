CREATE TABLE "commanders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(64) NOT NULL,
	"type" "troop_type" NOT NULL,
	"health" integer NOT NULL,
	"strength" integer NOT NULL,
	"dexterity" integer NOT NULL,
	"intelligence" integer NOT NULL,
	"siege" integer NOT NULL,
	"leadership" integer NOT NULL,
	"discipline" integer NOT NULL,
	"training" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kingdom_commanders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"rank" integer DEFAULT 1 NOT NULL,
	"experience" integer DEFAULT 0 NOT NULL,
	"kingdom_id" uuid NOT NULL,
	"commander_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "commander_id" uuid;--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "lieutenant_id" uuid;--> statement-breakpoint
ALTER TABLE "kingdom_commanders" ADD CONSTRAINT "kingdom_commanders_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_commanders" ADD CONSTRAINT "kingdom_commanders_commander_id_commanders_id_fk" FOREIGN KEY ("commander_id") REFERENCES "public"."commanders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_commander_id_commanders_id_fk" FOREIGN KEY ("commander_id") REFERENCES "public"."commanders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_lieutenant_id_commanders_id_fk" FOREIGN KEY ("lieutenant_id") REFERENCES "public"."commanders"("id") ON DELETE no action ON UPDATE no action;