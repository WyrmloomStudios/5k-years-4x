ALTER TYPE "public"."march_status" ADD VALUE 'gathering';--> statement-breakpoint
ALTER TABLE "marches" DROP CONSTRAINT "marches_target_exclusive";--> statement-breakpoint
ALTER TABLE "marches" ADD COLUMN "target_node_id" uuid;--> statement-breakpoint
ALTER TABLE "nodes" ADD COLUMN "occupied_by_march_id" uuid;--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_target_node_id_nodes_id_fk" FOREIGN KEY ("target_node_id") REFERENCES "public"."nodes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_occupied_by_march_id_marches_id_fk" FOREIGN KEY ("occupied_by_march_id") REFERENCES "public"."marches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marches_target_node_idx" ON "marches" USING btree ("target_node_id");--> statement-breakpoint
CREATE INDEX "nodes_occupied_idx" ON "nodes" USING btree ("occupied_by_march_id");--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_target_exclusive" CHECK (("marches"."target_kingdom_id" IS NULL OR "marches"."target_npc_id" IS NULL)
        AND ("marches"."target_kingdom_id" IS NULL OR "marches"."target_node_id" IS NULL)
        AND ("marches"."target_npc_id" IS NULL OR "marches"."target_node_id" IS NULL));