CREATE TABLE "battlefields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cell_x" integer NOT NULL,
	"cell_y" integer NOT NULL,
	"casualties" real DEFAULT 0 NOT NULL,
	"mix" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"first_at" timestamp DEFAULT now() NOT NULL,
	"last_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "battlefields_cell_idx" ON "battlefields" USING btree ("cell_x","cell_y");