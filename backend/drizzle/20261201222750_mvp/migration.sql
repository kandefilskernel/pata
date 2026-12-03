CREATE TYPE "etat_stock" AS ENUM('j_en_ai', 'peu', 'fini');--> statement-breakpoint
CREATE TYPE "langue" AS ENUM('fr', 'sw', 'ln');--> statement-breakpoint
CREATE TYPE "statut_demande" AS ENUM('ouverte', 'satisfaite', 'expiree');--> statement-breakpoint
CREATE TYPE "type_notification" AS ENUM('demande', 'reponse', 'rappel_stock', 'alerte');--> statement-breakpoint
CREATE TABLE "codes_sms" (
	"telephone" text PRIMARY KEY,
	"code_hash" text NOT NULL,
	"expire_le" timestamp with time zone NOT NULL,
	"essais" integer DEFAULT 0 NOT NULL,
	"envois" integer DEFAULT 1 NOT NULL,
	"fenetre_debut" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "demandes" (
	"id" uuid PRIMARY KEY,
	"vendeur_id" uuid NOT NULL,
	"produit_id" uuid NOT NULL,
	"diffusee_au_reseau" boolean DEFAULT false NOT NULL,
	"statut" "statut_demande" DEFAULT 'ouverte'::"statut_demande" NOT NULL,
	"photo_article" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"nom" text NOT NULL,
	"ville" text NOT NULL,
	"zone" text
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"vendeur_id" uuid NOT NULL,
	"type" "type_notification" NOT NULL,
	"demande_id" uuid,
	"lue" boolean DEFAULT false NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "produits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"nom" text NOT NULL,
	"categorie" text,
	"unite" text
);
--> statement-breakpoint
CREATE TABLE "stocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"vendeur_id" uuid NOT NULL,
	"produit_id" uuid NOT NULL,
	"etat" "etat_stock" NOT NULL,
	"prix_indicatif" integer,
	"mis_a_jour_le" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendeurs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"telephone" text NOT NULL UNIQUE,
	"nom" text,
	"marche_id" uuid,
	"categorie_principale" text,
	"emplacement" text,
	"photo_etal" text,
	"langue" "langue" DEFAULT 'fr'::"langue" NOT NULL,
	"reseau_actif" boolean DEFAULT false NOT NULL,
	"heures_ouverture" text,
	"jeton_push" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "demandes_statut_cree_idx" ON "demandes" ("statut","cree_le");--> statement-breakpoint
CREATE INDEX "notifications_vendeur_idx" ON "notifications" ("vendeur_id","cree_le");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_vendeur_demande_unique" ON "notifications" ("vendeur_id","demande_id");--> statement-breakpoint
CREATE UNIQUE INDEX "produits_nom_unique" ON "produits" (lower("nom"));--> statement-breakpoint
CREATE UNIQUE INDEX "stocks_vendeur_produit_unique" ON "stocks" ("vendeur_id","produit_id");--> statement-breakpoint
CREATE INDEX "stocks_produit_etat_idx" ON "stocks" ("produit_id","etat");--> statement-breakpoint
CREATE INDEX "vendeurs_marche_reseau_idx" ON "vendeurs" ("marche_id","reseau_actif");--> statement-breakpoint
ALTER TABLE "demandes" ADD CONSTRAINT "demandes_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "demandes" ADD CONSTRAINT "demandes_produit_id_produits_id_fkey" FOREIGN KEY ("produit_id") REFERENCES "produits"("id");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_demande_id_demandes_id_fkey" FOREIGN KEY ("demande_id") REFERENCES "demandes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "stocks" ADD CONSTRAINT "stocks_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "stocks" ADD CONSTRAINT "stocks_produit_id_produits_id_fkey" FOREIGN KEY ("produit_id") REFERENCES "produits"("id");--> statement-breakpoint
ALTER TABLE "vendeurs" ADD CONSTRAINT "vendeurs_marche_id_marches_id_fkey" FOREIGN KEY ("marche_id") REFERENCES "marches"("id");