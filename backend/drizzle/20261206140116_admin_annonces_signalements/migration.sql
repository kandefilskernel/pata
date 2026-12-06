CREATE TYPE "cible_signalement" AS ENUM('photo', 'vendeur');--> statement-breakpoint
CREATE TYPE "genre_annonce" AS ENUM('annonce', 'avertissement');--> statement-breakpoint
CREATE TYPE "motif_signalement" AS ENUM('photo_choquante', 'malhonnete', 'autre');--> statement-breakpoint
CREATE TYPE "statut_signalement" AS ENUM('ouvert', 'retenu', 'rejete');--> statement-breakpoint
ALTER TYPE "type_notification" ADD VALUE 'annonce';--> statement-breakpoint
CREATE TABLE "annonces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"admin_id" uuid,
	"genre" "genre_annonce" DEFAULT 'annonce'::"genre_annonce" NOT NULL,
	"marche_id" uuid,
	"vendeur_id" uuid,
	"message" text NOT NULL,
	"destinataires" integer,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notes_admin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"vendeur_id" uuid NOT NULL,
	"admin_id" uuid,
	"texte" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "signalements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"auteur_id" uuid NOT NULL,
	"cible" "cible_signalement" NOT NULL,
	"photo_url" text,
	"vendeur_id" uuid,
	"motif" "motif_signalement" NOT NULL,
	"commentaire" text,
	"statut" "statut_signalement" DEFAULT 'ouvert'::"statut_signalement" NOT NULL,
	"traite_par" uuid,
	"traite_le" timestamp with time zone,
	"decision" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signalements_cible_renseignee" CHECK (("cible" = 'photo' and "photo_url" is not null) or ("cible" = 'vendeur' and "vendeur_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "annonce_id" uuid;--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "suspendu_jusqu_a" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "motif_suspension" text;--> statement-breakpoint
CREATE INDEX "annonces_cree_idx" ON "annonces" ("cree_le");--> statement-breakpoint
CREATE INDEX "annonces_vendeur_idx" ON "annonces" ("vendeur_id");--> statement-breakpoint
CREATE INDEX "notes_admin_vendeur_idx" ON "notes_admin" ("vendeur_id","cree_le");--> statement-breakpoint
CREATE INDEX "reponses_vendeur_cree_idx" ON "reponses" ("vendeur_id","cree_le");--> statement-breakpoint
CREATE UNIQUE INDEX "signalements_auteur_cible_unique" ON "signalements" ("auteur_id","cible",coalesce("photo_url", "vendeur_id"::text));--> statement-breakpoint
CREATE INDEX "signalements_statut_cree_idx" ON "signalements" ("statut","cree_le");--> statement-breakpoint
CREATE INDEX "signalements_vendeur_idx" ON "signalements" ("vendeur_id");--> statement-breakpoint
ALTER TABLE "annonces" ADD CONSTRAINT "annonces_admin_id_vendeurs_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "vendeurs"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "annonces" ADD CONSTRAINT "annonces_marche_id_marches_id_fkey" FOREIGN KEY ("marche_id") REFERENCES "marches"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "annonces" ADD CONSTRAINT "annonces_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notes_admin" ADD CONSTRAINT "notes_admin_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notes_admin" ADD CONSTRAINT "notes_admin_admin_id_vendeurs_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "vendeurs"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_annonce_id_annonces_id_fkey" FOREIGN KEY ("annonce_id") REFERENCES "annonces"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "signalements" ADD CONSTRAINT "signalements_auteur_id_vendeurs_id_fkey" FOREIGN KEY ("auteur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "signalements" ADD CONSTRAINT "signalements_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "signalements" ADD CONSTRAINT "signalements_traite_par_vendeurs_id_fkey" FOREIGN KEY ("traite_par") REFERENCES "vendeurs"("id") ON DELETE SET NULL;