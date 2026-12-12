CREATE TYPE "statut_demande_logement" AS ENUM('ouverte', 'trouvee');--> statement-breakpoint
ALTER TYPE "type_notification" ADD VALUE 'logement';--> statement-breakpoint
CREATE TABLE "demandes_logement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"auteur_id" uuid NOT NULL,
	"ville" text NOT NULL,
	"quartier" text NOT NULL,
	"budget_max" integer NOT NULL,
	"devise" "devise" DEFAULT 'USD'::"devise" NOT NULL,
	"chambres" integer,
	"note" text,
	"statut" "statut_demande_logement" DEFAULT 'ouverte'::"statut_demande_logement" NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reponses_logement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"demande_id" uuid NOT NULL,
	"commissionnaire_id" uuid NOT NULL,
	"bien_id" uuid,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "demande_logement_id" uuid;--> statement-breakpoint
CREATE INDEX "demandes_logement_ville_statut_idx" ON "demandes_logement" ("ville","statut","cree_le");--> statement-breakpoint
CREATE INDEX "demandes_logement_auteur_idx" ON "demandes_logement" ("auteur_id","cree_le");--> statement-breakpoint
CREATE UNIQUE INDEX "reponses_logement_unique" ON "reponses_logement" ("demande_id","commissionnaire_id");--> statement-breakpoint
ALTER TABLE "demandes_logement" ADD CONSTRAINT "demandes_logement_auteur_id_vendeurs_id_fkey" FOREIGN KEY ("auteur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_demande_logement_id_demandes_logement_id_fkey" FOREIGN KEY ("demande_logement_id") REFERENCES "demandes_logement"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reponses_logement" ADD CONSTRAINT "reponses_logement_demande_id_demandes_logement_id_fkey" FOREIGN KEY ("demande_id") REFERENCES "demandes_logement"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reponses_logement" ADD CONSTRAINT "reponses_logement_commissionnaire_id_vendeurs_id_fkey" FOREIGN KEY ("commissionnaire_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reponses_logement" ADD CONSTRAINT "reponses_logement_bien_id_biens_id_fkey" FOREIGN KEY ("bien_id") REFERENCES "biens"("id") ON DELETE SET NULL;