CREATE TYPE "statut_remise" AS ENUM('declaree', 'recue', 'contestee');--> statement-breakpoint
CREATE TABLE "remises_pot" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"likelemba_id" uuid NOT NULL,
	"tour" integer NOT NULL,
	"beneficiaire_id" uuid NOT NULL,
	"remetteur_id" uuid NOT NULL,
	"montant" integer NOT NULL,
	"devise" "devise" NOT NULL,
	"mode" "mode_paiement" NOT NULL,
	"operateur" "operateur_mobile",
	"reference_transaction" text,
	"statut" "statut_remise" DEFAULT 'declaree'::"statut_remise" NOT NULL,
	"motif_litige" text,
	"recue_le" timestamp with time zone,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "remises_pot_montant_positif" CHECK ("montant" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "remises_pot_tour_unique" ON "remises_pot" ("likelemba_id","tour","beneficiaire_id");--> statement-breakpoint
CREATE UNIQUE INDEX "remises_pot_reference_unique" ON "remises_pot" ("reference_transaction");--> statement-breakpoint
CREATE INDEX "remises_pot_beneficiaire_idx" ON "remises_pot" ("beneficiaire_id");--> statement-breakpoint
ALTER TABLE "remises_pot" ADD CONSTRAINT "remises_pot_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "remises_pot" ADD CONSTRAINT "remises_pot_beneficiaire_id_vendeurs_id_fkey" FOREIGN KEY ("beneficiaire_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "remises_pot" ADD CONSTRAINT "remises_pot_remetteur_id_vendeurs_id_fkey" FOREIGN KEY ("remetteur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;