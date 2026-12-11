ALTER TABLE "vendeurs" ADD COLUMN "pin_hash" text;--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "pin_essais" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vendeurs" ADD COLUMN "pin_bloque_jusqua" timestamp with time zone;