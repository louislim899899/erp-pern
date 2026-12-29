ALTER TABLE "InvoiceIntake" ADD COLUMN "kind" "DocumentKind" NOT NULL DEFAULT 'INVOICE', ADD COLUMN "direction" "Direction" NOT NULL DEFAULT 'INCOMING';
CREATE INDEX "InvoiceIntake_kind_direction_createdAt_idx" ON "InvoiceIntake"("kind", "direction", "createdAt");
