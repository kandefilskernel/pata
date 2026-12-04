CREATE TYPE "frequence_likelemba" AS ENUM('jour', 'semaine', 'mois');--> statement-breakpoint
CREATE TYPE "type_caisse" AS ENUM('vente', 'achat', 'depense');--> statement-breakpoint
ALTER TYPE "type_notification" ADD VALUE 'likelemba';--> statement-breakpoint
CREATE TABLE "cotisations" (
	"likelemba_id" uuid NOT NULL,
	"tour" integer NOT NULL,
	"vendeur_id" uuid NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "likelembas" (
	"id" uuid PRIMARY KEY,
	"nom" text NOT NULL,
	"createur_id" uuid NOT NULL,
	"montant" integer NOT NULL,
	"frequence" "frequence_likelemba" NOT NULL,
	"debut" date NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "likelembas_montant_positif" CHECK ("montant" > 0)
);
--> statement-breakpoint
CREATE TABLE "membres_likelemba" (
	"likelemba_id" uuid NOT NULL,
	"vendeur_id" uuid NOT NULL,
	"ordre" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "operations_caisse" (
	"id" uuid PRIMARY KEY,
	"vendeur_id" uuid NOT NULL,
	"type" "type_caisse" NOT NULL,
	"montant" integer NOT NULL,
	"libelle" text,
	"jour" date NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operations_caisse_montant_positif" CHECK ("montant" > 0)
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "likelemba_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "cotisations_unique" ON "cotisations" ("likelemba_id","tour","vendeur_id");--> statement-breakpoint
CREATE INDEX "likelembas_createur_idx" ON "likelembas" ("createur_id");--> statement-breakpoint
CREATE UNIQUE INDEX "membres_likelemba_unique" ON "membres_likelemba" ("likelemba_id","vendeur_id");--> statement-breakpoint
CREATE UNIQUE INDEX "membres_likelemba_ordre_unique" ON "membres_likelemba" ("likelemba_id","ordre");--> statement-breakpoint
CREATE INDEX "membres_likelemba_vendeur_idx" ON "membres_likelemba" ("vendeur_id");--> statement-breakpoint
CREATE INDEX "operations_caisse_vendeur_jour_idx" ON "operations_caisse" ("vendeur_id","jour");--> statement-breakpoint
ALTER TABLE "cotisations" ADD CONSTRAINT "cotisations_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "cotisations" ADD CONSTRAINT "cotisations_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "likelembas" ADD CONSTRAINT "likelembas_createur_id_vendeurs_id_fkey" FOREIGN KEY ("createur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "membres_likelemba" ADD CONSTRAINT "membres_likelemba_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "membres_likelemba" ADD CONSTRAINT "membres_likelemba_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "operations_caisse" ADD CONSTRAINT "operations_caisse_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;