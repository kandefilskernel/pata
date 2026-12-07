CREATE TABLE "tours_likelemba" (
	"likelemba_id" uuid NOT NULL,
	"tour" integer NOT NULL,
	"vendeur_id" uuid NOT NULL
);
--> statement-breakpoint
DROP INDEX "membres_likelemba_ordre_unique";--> statement-breakpoint
ALTER TABLE "echanges_tour" ADD COLUMN "tour_demandeur" integer;--> statement-breakpoint
ALTER TABLE "echanges_tour" ADD COLUMN "tour_autre" integer;--> statement-breakpoint
ALTER TABLE "membres_likelemba" ADD COLUMN "demi_parts" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tours_likelemba_unique" ON "tours_likelemba" ("likelemba_id","tour","vendeur_id");--> statement-breakpoint
CREATE INDEX "tours_likelemba_vendeur_idx" ON "tours_likelemba" ("vendeur_id");--> statement-breakpoint
ALTER TABLE "tours_likelemba" ADD CONSTRAINT "tours_likelemba_likelemba_id_likelembas_id_fkey" FOREIGN KEY ("likelemba_id") REFERENCES "likelembas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tours_likelemba" ADD CONSTRAINT "tours_likelemba_vendeur_id_vendeurs_id_fkey" FOREIGN KEY ("vendeur_id") REFERENCES "vendeurs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "membres_likelemba" ADD CONSTRAINT "membres_likelemba_parts" CHECK ("demi_parts" in (1, 2, 4));--> statement-breakpoint
-- Likelembas existantes : un tour par membre, son ordre.
INSERT INTO "tours_likelemba" ("likelemba_id", "tour", "vendeur_id")
SELECT "likelemba_id", "ordre", "vendeur_id" FROM "membres_likelemba";--> statement-breakpoint
-- Échanges déjà enregistrés : les tours actuels des deux membres.
UPDATE "echanges_tour" e SET
  "tour_demandeur" = (SELECT m."ordre" FROM "membres_likelemba" m WHERE m."likelemba_id" = e."likelemba_id" AND m."vendeur_id" = e."demandeur_id"),
  "tour_autre" = (SELECT m."ordre" FROM "membres_likelemba" m WHERE m."likelemba_id" = e."likelemba_id" AND m."vendeur_id" = e."autre_id");
