ALTER TYPE "type_notification" ADD VALUE 'recommandation';--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"recommandation_id" uuid NOT NULL,
	"auteur_id" uuid NOT NULL,
	"cible_id" uuid NOT NULL,
	"valeur" integer NOT NULL,
	"commentaire" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_valeur_1_a_5" CHECK ("valeur" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "recommandations" (
	"id" uuid PRIMARY KEY,
	"demande_id" uuid,
	"vendeur_source_id" uuid NOT NULL,
	"vendeur_destination_id" uuid NOT NULL,
	"confirmee" boolean,
	"prime" integer,
	"prime_recue" boolean DEFAULT false NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reponses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"demande_id" uuid NOT NULL,
	"vendeur_id" uuid NOT NULL,
	"disponible" boolean NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "reponse_id" uuid;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "recommandation_id" uuid;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "produit_id" uuid;--> statement-breakpoint
DROP INDEX "notifications_vendeur_demande_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_vendeur_demande_unique" ON "notifications" ("vendeur_id","demande_id") WHERE "type" = 'demande';--> statement-breakpoint
CREATE UNIQUE INDEX "notes_recommandation_auteur_unique" ON "notes" ("recommandation_id","auteur_id");--> statement-breakpoint
CREATE INDEX "notes_cible_idx" ON "notes" ("cible_id");--> statement-breakpoint
CREATE INDEX "recommandations_source_idx" ON "recommandations" ("vendeur_source_id","cree_le");--> statement-breakpoint
CREATE INDEX "recommandations_destination_idx" ON "recommandations" ("vendeur_destination_id","cree_le");--> statement-breakpoint
CREATE UNIQUE INDEX "reponses_demande_vendeur_unique" ON "reponses" ("demande_id","vendeur_id");--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_recommandation_id_recommandations_id_fkey" FOREIGN KEY ("recommandation_id") REFERENCES "recommandations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_auteur_id_vendeurs_id_fkey" FOREIGN KEY ("auteur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_cible_id_vendeurs_id_fkey" FOREIGN KEY ("cible_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_reponse_id_reponses_id_fkey" FOREIGN KEY ("reponse_id") REFERENCES "reponses"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recommandation_id_recommandations_id_fkey" FOREIGN KEY ("recommandation_id") REFERENCES "recommandations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_produit_id_produits_id_fkey" FOREIGN KEY ("produit_id") REFERENCES "produits"("id");--> statement-breakpoint
ALTER TABLE "recommandations" ADD CONSTRAINT "recommandations_demande_id_demandes_id_fkey" FOREIGN KEY ("demande_id") REFERENCES "demandes"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "recommandations" ADD CONSTRAINT "recommandations_vendeur_source_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_source_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "recommandations" ADD CONSTRAINT "recommandations_vendeur_destination_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_destination_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reponses" ADD CONSTRAINT "reponses_demande_id_demandes_id_fkey" FOREIGN KEY ("demande_id") REFERENCES "demandes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reponses" ADD CONSTRAINT "reponses_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;