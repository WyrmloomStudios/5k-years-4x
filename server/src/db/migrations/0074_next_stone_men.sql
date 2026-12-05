CREATE TABLE "commander_talent_trees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"commander_id" uuid NOT NULL,
	"tree_id" uuid NOT NULL,
	"display_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kingdom_commander_talents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_commander_id" uuid NOT NULL,
	"talent_id" uuid NOT NULL,
	"rank" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "kingdom_commander_talents_rank_positive" CHECK ("kingdom_commander_talents"."rank" > 0)
);
--> statement-breakpoint
CREATE TABLE "talent_trees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(64) NOT NULL,
	"specialization" "commander_specialization" NOT NULL,
	"icon_key" varchar(255) NOT NULL,
	CONSTRAINT "talent_trees_name_unique" UNIQUE("name"),
	CONSTRAINT "talent_trees_specialization_unique" UNIQUE("specialization")
);
--> statement-breakpoint
CREATE TABLE "talents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tree_id" uuid NOT NULL,
	"name" varchar(64) NOT NULL,
	"icon_key" varchar(255) NOT NULL,
	"description_template" text NOT NULL,
	"max_rank" integer DEFAULT 5 NOT NULL,
	"grid_row" integer NOT NULL,
	"grid_column" integer NOT NULL,
	"requires_talent_id" uuid,
	"requires_points_in_tree" integer DEFAULT 0 NOT NULL,
	"effects" jsonb NOT NULL,
	"grants_skill_id" uuid,
	CONSTRAINT "talents_max_rank_positive" CHECK ("talents"."max_rank" > 0)
);
--> statement-breakpoint
ALTER TABLE "npc_definitions" ADD COLUMN "prefab_key" varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE "commander_talent_trees" ADD CONSTRAINT "commander_talent_trees_commander_id_commanders_id_fk" FOREIGN KEY ("commander_id") REFERENCES "public"."commanders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commander_talent_trees" ADD CONSTRAINT "commander_talent_trees_tree_id_talent_trees_id_fk" FOREIGN KEY ("tree_id") REFERENCES "public"."talent_trees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_commander_talents" ADD CONSTRAINT "kingdom_commander_talents_kingdom_commander_id_kingdom_commanders_id_fk" FOREIGN KEY ("kingdom_commander_id") REFERENCES "public"."kingdom_commanders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_commander_talents" ADD CONSTRAINT "kingdom_commander_talents_talent_id_talents_id_fk" FOREIGN KEY ("talent_id") REFERENCES "public"."talents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talents" ADD CONSTRAINT "talents_tree_id_talent_trees_id_fk" FOREIGN KEY ("tree_id") REFERENCES "public"."talent_trees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talents" ADD CONSTRAINT "talents_requires_talent_id_talents_id_fk" FOREIGN KEY ("requires_talent_id") REFERENCES "public"."talents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talents" ADD CONSTRAINT "talents_grants_skill_id_skills_id_fk" FOREIGN KEY ("grants_skill_id") REFERENCES "public"."skills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commander_talent_trees_unique_idx" ON "commander_talent_trees" USING btree ("commander_id","tree_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kingdom_commander_talents_unique_idx" ON "kingdom_commander_talents" USING btree ("kingdom_commander_id","talent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "talents_tree_cell_idx" ON "talents" USING btree ("tree_id","grid_row","grid_column");