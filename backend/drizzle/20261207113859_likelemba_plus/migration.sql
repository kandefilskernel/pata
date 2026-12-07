CREATE TYPE "statut_echange" AS ENUM('en_attente', 'accepte', 'refuse', 'annule');--> statement-breakpoint
CREATE TABLE "echanges_tour" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"likelemba_id" uuid NOT NULL,
	"demandeur_id" uuid NOT NULL,
	"autre_id" uuid NOT NULL,
	"motif" text,
	"statut" "statut_echange" DEFAULT 'en_attente'::"statut_echange" NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"repondu_le" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "remplacements_likelemba" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"likelemba_id" uuid NOT NULL,
	"sortant_id" uuid NOT NULL,
	"remplacante_id" uuid NOT NULL,
	"ordre" integer NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sorties_caisse_sociale" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"likelemba_id" uuid NOT NULL,
	"beneficiaire_id" uuid NOT NULL,
	"montant" integer NOT NULL,
	"motif" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sorties_caisse_sociale_montant_positif" CHECK ("montant" > 0)
);
--> statement-breakpoint
ALTER TABLE "likelembas" ADD COLUMN "ordre_tire" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "likelembas" ADD COLUMN "amende_par_jour" integer;--> statement-breakpoint
ALTER TABLE "likelembas" ADD COLUMN "caisse_sociale" integer;--> statement-breakpoint
ALTER TABLE "likelembas" ADD COLUMN "precedente_id" uuid;--> statement-breakpoint
ALTER TABLE "likelembas" ADD COLUMN "cycle" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "detail" text;--> statement-breakpoint
CREATE INDEX "echanges_tour_likelemba_idx" ON "echanges_tour" ("likelemba_id","cree_le");--> statement-breakpoint
CREATE INDEX "remplacements_likelemba_likelemba_idx" ON "remplacements_likelemba" ("likelemba_id");--> statement-breakpoint
CREATE INDEX "sorties_caisse_sociale_likelemba_idx" ON "sorties_caisse_sociale" ("likelemba_id");--> statement-breakpoint
ALTER TABLE "echanges_tour" ADD CONSTRAINT "echanges_tour_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "echanges_tour" ADD CONSTRAINT "echanges_tour_demandeur_id_vendeurs_id_fkey" FOREIGN KEY ("demandeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "echanges_tour" ADD CONSTRAINT "echanges_tour_autre_id_vendeurs_id_fkey" FOREIGN KEY ("autre_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "likelembas" ADD CONSTRAINT "likelembas_precedente_id_likelembas_id_fkey" FOREIGN KEY ("precedente_id") REFERENCES "likelembas"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "remplacements_likelemba" ADD CONSTRAINT "remplacements_likelemba_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "remplacements_likelemba" ADD CONSTRAINT "remplacements_likelemba_sortant_id_vendeurs_id_fkey" FOREIGN KEY ("sortant_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "remplacements_likelemba" ADD CONSTRAINT "remplacements_likelemba_remplacante_id_vendeurs_id_fkey" FOREIGN KEY ("remplacante_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sorties_caisse_sociale" ADD CONSTRAINT "sorties_caisse_sociale_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sorties_caisse_sociale" ADD CONSTRAINT "sorties_caisse_sociale_beneficiaire_id_vendeurs_id_fkey" FOREIGN KEY ("beneficiaire_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "likelembas" ADD CONSTRAINT "likelembas_amende_positive" CHECK ("amende_par_jour" is null or "amende_par_jour" > 0);--> statement-breakpoint
ALTER TABLE "likelembas" ADD CONSTRAINT "likelembas_caisse_positive" CHECK ("caisse_sociale" is null or "caisse_sociale" > 0);