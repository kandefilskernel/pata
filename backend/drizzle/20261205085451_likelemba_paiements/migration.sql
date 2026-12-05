CREATE TYPE "devise" AS ENUM('CDF', 'USD');--> statement-breakpoint
CREATE TYPE "mode_paiement" AS ENUM('mobile_money', 'especes');--> statement-breakpoint
CREATE TYPE "operateur_mobile" AS ENUM('mpesa', 'airtel', 'orange');--> statement-breakpoint
CREATE TYPE "statut_paiement" AS ENUM('declare', 'valide', 'conteste', 'rejete');--> statement-breakpoint
CREATE TABLE "paiements_likelemba" (
	"id" uuid PRIMARY KEY,
	"likelemba_id" uuid NOT NULL,
	"tour" integer NOT NULL,
	"payeur_id" uuid NOT NULL,
	"receveur_id" uuid NOT NULL,
	"montant" integer NOT NULL,
	"devise" "devise" NOT NULL,
	"mode" "mode_paiement" NOT NULL,
	"operateur" "operateur_mobile",
	"reference_transaction" text,
	"sms_brut_hash" text,
	"statut" "statut_paiement" DEFAULT 'declare'::"statut_paiement" NOT NULL,
	"code_echoue" boolean DEFAULT false NOT NULL,
	"date_declaration_local" timestamp with time zone NOT NULL,
	"valide_le" timestamp with time zone,
	"motif_litige" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "paiements_likelemba_montant_positif" CHECK ("montant" > 0)
);
--> statement-breakpoint
ALTER TABLE "likelembas" ADD COLUMN "devise" "devise" DEFAULT 'CDF'::"devise" NOT NULL;--> statement-breakpoint
ALTER TABLE "likelembas" ADD COLUMN "regles" text;--> statement-breakpoint
ALTER TABLE "membres_likelemba" ADD COLUMN "operateur" "operateur_mobile";--> statement-breakpoint
ALTER TABLE "membres_likelemba" ADD COLUMN "numero_mobile" text;--> statement-breakpoint
ALTER TABLE "membres_likelemba" ADD COLUMN "regles_acceptees_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "membres_likelemba" ADD COLUMN "cle_confirmation" text DEFAULT replace(gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "paiements_likelemba_reference_unique" ON "paiements_likelemba" ("reference_transaction");--> statement-breakpoint
CREATE UNIQUE INDEX "paiements_likelemba_sms_unique" ON "paiements_likelemba" ("sms_brut_hash");--> statement-breakpoint
CREATE INDEX "paiements_likelemba_tour_idx" ON "paiements_likelemba" ("likelemba_id","tour");--> statement-breakpoint
CREATE INDEX "paiements_likelemba_payeur_idx" ON "paiements_likelemba" ("payeur_id","cree_le");--> statement-breakpoint
ALTER TABLE "paiements_likelemba" ADD CONSTRAINT "paiements_likelemba_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paiements_likelemba" ADD CONSTRAINT "paiements_likelemba_payeur_id_vendeurs_id_fkey" FOREIGN KEY ("payeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paiements_likelemba" ADD CONSTRAINT "paiements_likelemba_receveur_id_vendeurs_id_fkey" FOREIGN KEY ("receveur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;