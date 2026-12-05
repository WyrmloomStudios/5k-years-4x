CREATE TYPE "public"."alliance_role" AS ENUM('leader', 'officer', 'member');--> statement-breakpoint
CREATE TYPE "public"."building_type" AS ENUM('castle', 'farm', 'lumber_mill', 'mine', 'gold_vault', 'barracks', 'wall', 'academy', 'hospital');--> statement-breakpoint
CREATE TYPE "public"."march_status" AS ENUM('marching', 'holding', 'sieging', 'battling', 'returning', 'arrived', 'reinforcing', 'rallying', 'broken');--> statement-breakpoint
CREATE TYPE "public"."march_type" AS ENUM('attack', 'reinforce', 'gather');--> statement-breakpoint
CREATE TYPE "public"."siege_status" AS ENUM('none', 'camping', 'engaging', 'broken');--> statement-breakpoint
CREATE TYPE "public"."troop_type" AS ENUM('infantry', 'cavalry', 'archer', 'siege');--> statement-breakpoint
CREATE TABLE "alliance_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"alliance_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"role" "alliance_role" DEFAULT 'member' NOT NULL,
	"joined_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "alliances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(64) NOT NULL,
	"tag" varchar(5) NOT NULL,
	"leader_player_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "buildings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_id" uuid NOT NULL,
	"type" "building_type" NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"is_upgrading" boolean DEFAULT false NOT NULL,
	"upgrade_started_at" timestamp,
	"upgrade_finishes_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kingdom_troops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_id" uuid NOT NULL,
	"troop_id" uuid NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"wounded_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kingdoms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"name" varchar(64) NOT NULL,
	"map_x" integer NOT NULL,
	"map_y" integer NOT NULL,
	"food" bigint DEFAULT 500 NOT NULL,
	"wood" bigint DEFAULT 500 NOT NULL,
	"stone" bigint DEFAULT 500 NOT NULL,
	"gold" bigint DEFAULT 100 NOT NULL,
	"food_cap" bigint DEFAULT 10000 NOT NULL,
	"wood_cap" bigint DEFAULT 10000 NOT NULL,
	"stone_cap" bigint DEFAULT 10000 NOT NULL,
	"gold_cap" bigint DEFAULT 5000 NOT NULL,
	"food_per_hour" integer DEFAULT 100 NOT NULL,
	"wood_per_hour" integer DEFAULT 100 NOT NULL,
	"stone_per_hour" integer DEFAULT 100 NOT NULL,
	"gold_per_hour" integer DEFAULT 50 NOT NULL,
	"resources_last_calculated_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attacker_kingdom_id" uuid NOT NULL,
	"target_kingdom_id" uuid,
	"type" "march_type" DEFAULT 'attack' NOT NULL,
	"status" "march_status" DEFAULT 'marching' NOT NULL,
	"siege_status" "siege_status" DEFAULT 'none' NOT NULL,
	"infantry_count" integer DEFAULT 0 NOT NULL,
	"cavalry_count" integer DEFAULT 0 NOT NULL,
	"archer_count" integer DEFAULT 0 NOT NULL,
	"siege_count" integer DEFAULT 0 NOT NULL,
	"start_x" real NOT NULL,
	"start_y" real NOT NULL,
	"end_x" real NOT NULL,
	"end_y" real NOT NULL,
	"path_points" text,
	"speed_units_per_second" real DEFAULT 2 NOT NULL,
	"departed_at" timestamp DEFAULT now() NOT NULL,
	"arrives_at" timestamp NOT NULL,
	"returns_at" timestamp,
	"siege_expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" varchar(32) NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" varchar(255) NOT NULL,
	"power" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "training_queues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kingdom_id" uuid NOT NULL,
	"troop_type" "troop_type" NOT NULL,
	"count" integer NOT NULL,
	"is_completed" boolean DEFAULT false NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finishes_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "troop_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"health" integer NOT NULL,
	"attack" integer NOT NULL,
	"defense" integer NOT NULL,
	"attack_range" integer DEFAULT 1 NOT NULL,
	"load" integer NOT NULL,
	"speed" real NOT NULL,
	"power" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "troops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(64) NOT NULL,
	"type" "troop_type" NOT NULL,
	"troop_stats_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alliance_members" ADD CONSTRAINT "alliance_members_alliance_id_alliances_id_fk" FOREIGN KEY ("alliance_id") REFERENCES "public"."alliances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliance_members" ADD CONSTRAINT "alliance_members_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliances" ADD CONSTRAINT "alliances_leader_player_id_players_id_fk" FOREIGN KEY ("leader_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_troops" ADD CONSTRAINT "kingdom_troops_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdom_troops" ADD CONSTRAINT "kingdom_troops_troop_id_troops_id_fk" FOREIGN KEY ("troop_id") REFERENCES "public"."troops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kingdoms" ADD CONSTRAINT "kingdoms_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_attacker_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("attacker_kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marches" ADD CONSTRAINT "marches_target_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("target_kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_queues" ADD CONSTRAINT "training_queues_kingdom_id_kingdoms_id_fk" FOREIGN KEY ("kingdom_id") REFERENCES "public"."kingdoms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troops" ADD CONSTRAINT "troops_troop_stats_id_troop_stats_id_fk" FOREIGN KEY ("troop_stats_id") REFERENCES "public"."troop_stats"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alliance_members_player_idx" ON "alliance_members" USING btree ("player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "alliances_tag_idx" ON "alliances" USING btree ("tag");--> statement-breakpoint
CREATE INDEX "buildings_kingdom_idx" ON "buildings" USING btree ("kingdom_id");--> statement-breakpoint
CREATE UNIQUE INDEX "buildings_kingdom_type_idx" ON "buildings" USING btree ("kingdom_id","type");--> statement-breakpoint
CREATE INDEX "buildings_upgrade_finish_idx" ON "buildings" USING btree ("upgrade_finishes_at");--> statement-breakpoint
CREATE INDEX "kingdom_troops_kingdom_idx" ON "kingdom_troops" USING btree ("kingdom_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kingdom_troops_kingdom_troop_idx" ON "kingdom_troops" USING btree ("kingdom_id","troop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kingdoms_player_idx" ON "kingdoms" USING btree ("player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kingdoms_coords_idx" ON "kingdoms" USING btree ("map_x","map_y");--> statement-breakpoint
CREATE INDEX "marches_attacker_idx" ON "marches" USING btree ("attacker_kingdom_id");--> statement-breakpoint
CREATE INDEX "marches_target_idx" ON "marches" USING btree ("target_kingdom_id");--> statement-breakpoint
CREATE INDEX "marches_arrives_idx" ON "marches" USING btree ("arrives_at");--> statement-breakpoint
CREATE INDEX "marches_status_idx" ON "marches" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "players_email_idx" ON "players" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "players_username_idx" ON "players" USING btree ("username");--> statement-breakpoint
CREATE INDEX "training_kingdom_idx" ON "training_queues" USING btree ("kingdom_id");--> statement-breakpoint
CREATE INDEX "training_finish_idx" ON "training_queues" USING btree ("finishes_at");--> statement-breakpoint
CREATE UNIQUE INDEX "troops_type_idx" ON "troops" USING btree ("type");--> statement-breakpoint
CREATE UNIQUE INDEX "troops_troop_stats_id_idx" ON "troops" USING btree ("troop_stats_id");