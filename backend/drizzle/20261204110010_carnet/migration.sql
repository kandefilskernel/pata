CREATE TYPE "statut_pret" AS ENUM('en_attente', 'en_cours', 'refuse', 'rendu');--> statement-breakpoint
ALTER TYPE "type_notification" ADD VALUE 'pret';--> statement-breakpoint
ALTER TYPE "type_notification" ADD VALUE 'credit';--> statement-breakpoint
CREATE TABLE "credits" (
	"id" uuid PRIMARY KEY,
	"vendeur_id" uuid NOT NULL,
	"client_nom" text NOT NULL,
	"client_telephone" text,
	"objet" text,
	"montant" integer NOT NULL,
	"echeance" date,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credits_montant_positif" CHECK ("montant" > 0)
);
--> statement-breakpoint
CREATE TABLE "paiements_credit" (
	"id" uuid PRIMARY KEY,
	"credit_id" uuid NOT NULL,
	"montant" integer NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "paiements_montant_positif" CHECK ("montant" > 0)
);
--> statement-breakpoint
CREATE TABLE "prets" (
	"id" uuid PRIMARY KEY,
	"preteur_id" uuid NOT NULL,
	"emprunteur_id" uuid NOT NULL,
	"objet" text NOT NULL,
	"valeur" integer,
	"echeance" date,
	"statut" "statut_pret" DEFAULT 'en_attente'::"statut_pret" NOT NULL,
	"rendu_le" timestamp with time zone,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "pret_id" uuid;--> statement-breakpoint
CREATE INDEX "credits_vendeur_idx" ON "credits" ("vendeur_id","cree_le");--> statement-breakpoint
CREATE INDEX "credits_echeance_idx" ON "credits" ("echeance");--> statement-breakpoint
CREATE INDEX "paiements_credit_idx" ON "paiements_credit" ("credit_id");--> statement-breakpoint
CREATE INDEX "prets_preteur_idx" ON "prets" ("preteur_id","cree_le");--> statement-breakpoint
CREATE INDEX "prets_emprunteur_idx" ON "prets" ("emprunteur_id","cree_le");--> statement-breakpoint
CREATE INDEX "prets_statut_echeance_idx" ON "prets" ("statut","echeance");--> statement-breakpoint
ALTER TABLE "credits" ADD CONSTRAINT "credits_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_pret_id_prets_id_fkey" FOREIGN KEY ("pret_id") REFERENCES "prets"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paiements_credit" ADD CONSTRAINT "paiements_credit_credit_id_credits_id_fkey" FOREIGN KEY ("credit_id") REFERENCES "credits"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "prets" ADD CONSTRAINT "prets_preteur_id_vendeurs_id_fkey" FOREIGN KEY ("preteur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "prets" ADD CONSTRAINT "prets_emprunteur_id_vendeurs_id_fkey" FOREIGN KEY ("emprunteur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;