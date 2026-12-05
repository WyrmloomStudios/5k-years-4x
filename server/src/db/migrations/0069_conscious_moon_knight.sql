CREATE TYPE "public"."alliance_rank" AS ENUM('r1', 'r2', 'r3', 'r4', 'chancellor', 'warlord', 'diplomat', 'marshal', 'leader');--> statement-breakpoint
CREATE TABLE "alliance_ranks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rank" "alliance_rank" NOT NULL,
	"name" varchar(32) NOT NULL,
	"level" integer NOT NULL,
	"is_office" boolean DEFAULT false NOT NULL,
	"can_invite" boolean DEFAULT false NOT NULL,
	"can_kick" boolean DEFAULT false NOT NULL,
	"can_promote" boolean DEFAULT false NOT NULL,
	"can_edit_settings" boolean DEFAULT false NOT NULL,
	"can_manage_diplomacy" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alliance_members" ADD COLUMN "rank" "alliance_rank" DEFAULT 'r1' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "alliance_ranks_rank_idx" ON "alliance_ranks" USING btree ("rank");--> statement-breakpoint
CREATE UNIQUE INDEX "alliance_members_office_idx" ON "alliance_members" USING btree ("alliance_id","rank") WHERE "alliance_members"."rank" in ('leader', 'marshal', 'diplomat', 'warlord', 'chancellor');--> statement-breakpoint
CREATE INDEX "alliance_members_alliance_rank_idx" ON "alliance_members" USING btree ("alliance_id","rank");