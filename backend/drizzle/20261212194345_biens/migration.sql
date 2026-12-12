CREATE TYPE "statut_bien" AS ENUM('disponible', 'loue', 'vendu');--> statement-breakpoint
CREATE TYPE "type_bien" AS ENUM('location', 'vente_maison', 'vente_terrain');--> statement-breakpoint
CREATE TABLE "biens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"auteur_id" uuid NOT NULL,
	"type" "type_bien" NOT NULL,
	"ville" text NOT NULL,
	"quartier" text NOT NULL,
	"prix" integer NOT NULL,
	"devise" "devise" DEFAULT 'USD'::"devise" NOT NULL,
	"chambres" integer,
	"garantie_mois" integer,
	"commission" text,
	"description" text,
	"photo" text,
	"statut" "statut_bien" DEFAULT 'disponible'::"statut_bien" NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"mis_a_jour_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "biens_ville_statut_type_idx" ON "biens" ("ville","statut","type");--> statement-breakpoint
CREATE INDEX "biens_auteur_idx" ON "biens" ("auteur_id","cree_le");--> statement-breakpoint
ALTER TABLE "biens" ADD CONSTRAINT "biens_auteur_id_vendeurs_id_fkey" FOREIGN KEY ("auteur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;