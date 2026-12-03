CREATE TYPE "role" AS ENUM('vendeur', 'grossiste', 'comite', 'admin');--> statement-breakpoint
CREATE TYPE "statut_commande" AS ENUM('ouverte', 'envoyee', 'livree', 'annulee');--> statement-breakpoint
ALTER TYPE "type_notification" ADD VALUE 'commande';--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"nom" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commandes_groupees" (
	"id" uuid PRIMARY KEY,
	"marche_id" uuid NOT NULL,
	"createur_id" uuid NOT NULL,
	"grossiste_id" uuid NOT NULL,
	"produit_id" uuid NOT NULL,
	"date_limite" timestamp with time zone NOT NULL,
	"statut" "statut_commande" DEFAULT 'ouverte'::"statut_commande" NOT NULL,
	"prix_unitaire" integer,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "participations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"commande_id" uuid NOT NULL,
	"vendeur_id" uuid NOT NULL,
	"quantite" integer NOT NULL,
	"mis_a_jour_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "participations_quantite_positive" CHECK ("quantite" > 0)
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "commande_id" uuid;--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "role" "role" DEFAULT 'vendeur'::"role" NOT NULL;--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "suspendu" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_nom_unique" ON "categories" (lower("nom"));--> statement-breakpoint
CREATE INDEX "commandes_marche_statut_idx" ON "commandes_groupees" ("marche_id","statut");--> statement-breakpoint
CREATE INDEX "commandes_grossiste_idx" ON "commandes_groupees" ("grossiste_id","statut");--> statement-breakpoint
CREATE INDEX "commandes_statut_limite_idx" ON "commandes_groupees" ("statut","date_limite");--> statement-breakpoint
CREATE UNIQUE INDEX "participations_commande_vendeur_unique" ON "participations" ("commande_id","vendeur_id");--> statement-breakpoint
ALTER TABLE "commandes_groupees" ADD CONSTRAINT "commandes_groupees_marche_id_marches_id_fkey" FOREIGN KEY ("marche_id") REFERENCES "marches"("id");--> statement-breakpoint
ALTER TABLE "commandes_groupees" ADD CONSTRAINT "commandes_groupees_createur_id_vendeurs_id_fkey" FOREIGN KEY ("createur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "commandes_groupees" ADD CONSTRAINT "commandes_groupees_grossiste_id_vendeurs_id_fkey" FOREIGN KEY ("grossiste_id") REFERENCES "vendeurs"("id");--> statement-breakpoint
ALTER TABLE "commandes_groupees" ADD CONSTRAINT "commandes_groupees_produit_id_produits_id_fkey" FOREIGN KEY ("produit_id") REFERENCES "produits"("id");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_commande_id_commandes_groupees_id_fkey" FOREIGN KEY ("commande_id") REFERENCES "commandes_groupees"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_commande_id_commandes_groupees_id_fkey" FOREIGN KEY ("commande_id") REFERENCES "commandes_groupees"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;