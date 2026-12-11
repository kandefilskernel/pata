ALTER TABLE "remises_pot" ADD COLUMN "tranche_par_id" uuid;--> statement-breakpoint
ALTER TABLE "remises_pot" ADD COLUMN "tranche_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "remises_pot" ADD CONSTRAINT "remises_pot_tranche_par_id_vendeurs_id_fkey" FOREIGN KEY ("tranche_par_id") REFERENCES "vendeurs"("id") ON DELETE SET NULL;