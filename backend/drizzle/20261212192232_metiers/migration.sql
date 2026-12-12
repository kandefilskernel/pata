CREATE TYPE "metier" AS ENUM('vendeur', 'commissionnaire', 'terrains', 'transporteur', 'artisan');--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "metier" "metier" DEFAULT 'vendeur'::"metier" NOT NULL;--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "ville" text;--> statement-breakpoint
CREATE INDEX "vendeurs_metier_ville_idx" ON "vendeurs" ("metier","ville");