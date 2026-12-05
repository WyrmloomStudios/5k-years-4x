CREATE TABLE "npc_definition_troops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"npc_definition_id" uuid NOT NULL,
	"troop_id" uuid NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "npc_definition_troops" ADD CONSTRAINT "npc_definition_troops_npc_definition_id_npc_definitions_id_fk" FOREIGN KEY ("npc_definition_id") REFERENCES "public"."npc_definitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "npc_definition_troops" ADD CONSTRAINT "npc_definition_troops_troop_id_troops_id_fk" FOREIGN KEY ("troop_id") REFERENCES "public"."troops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "npc_def_troops_definition_idx" ON "npc_definition_troops" USING btree ("npc_definition_id");--> statement-breakpoint
CREATE UNIQUE INDEX "npc_def_troops_definition_troop_idx" ON "npc_definition_troops" USING btree ("npc_definition_id","troop_id");--> statement-breakpoint
ALTER TABLE "npc_definitions" DROP COLUMN "infantry_count";--> statement-breakpoint
ALTER TABLE "npc_definitions" DROP COLUMN "cavalry_count";--> statement-breakpoint
ALTER TABLE "npc_definitions" DROP COLUMN "archer_count";--> statement-breakpoint
ALTER TABLE "npc_definitions" DROP COLUMN "siege_count";