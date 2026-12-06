CREATE TYPE "niveau_admin" AS ENUM('lecture', 'moderation', 'total');--> statement-breakpoint
CREATE TABLE "journal_admin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"admin_id" uuid,
	"action" text NOT NULL,
	"cible_type" text NOT NULL,
	"cible_id" text,
	"details" jsonb,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "niveau_admin" "niveau_admin";--> statement-breakpoint
CREATE INDEX "demandes_vendeur_cree_idx" ON "demandes" ("vendeur_id","cree_le");--> statement-breakpoint
CREATE INDEX "journal_admin_cree_idx" ON "journal_admin" ("cree_le");--> statement-breakpoint
CREATE INDEX "journal_admin_admin_idx" ON "journal_admin" ("admin_id","cree_le");--> statement-breakpoint
CREATE INDEX "journal_admin_cible_idx" ON "journal_admin" ("cible_type","cible_id");--> statement-breakpoint
CREATE INDEX "vendeurs_role_idx" ON "vendeurs" ("role");--> statement-breakpoint
ALTER TABLE "journal_admin" ADD CONSTRAINT "journal_admin_admin_id_vendeurs_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "vendeurs"("id") ON DELETE SET NULL;--> statement-breakpoint
-- Les membres de l'équipe déjà nommés gardent tous leurs droits.
UPDATE "vendeurs" SET "niveau_admin" = 'total' WHERE "role" = 'admin';
