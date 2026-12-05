ALTER TABLE "commanders" ADD COLUMN "hex_icon_key" varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "background_illustration_key" varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN "march_icon_key" varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE "kingdom_commanders" ADD COLUMN "march_icon_key" varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE "commanders" DROP COLUMN "icon_key";