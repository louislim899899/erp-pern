CREATE TABLE "InvoiceIntake" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL, "storageKey" TEXT NOT NULL,
  "mediaType" TEXT NOT NULL, "size" INTEGER NOT NULL, "fingerprint" TEXT NOT NULL,
  "uploaderId" TEXT NOT NULL, "projectId" TEXT, "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "result" JSONB, "error" TEXT, "attempt" INTEGER NOT NULL DEFAULT 0, "leaseUntil" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1, "documentId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "InvoiceIntake_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InvoiceIntake_fingerprint_key" ON "InvoiceIntake"("fingerprint");
CREATE UNIQUE INDEX "InvoiceIntake_storageKey_key" ON "InvoiceIntake"("storageKey");
CREATE UNIQUE INDEX "InvoiceIntake_documentId_key" ON "InvoiceIntake"("documentId");
CREATE INDEX "InvoiceIntake_status_leaseUntil_idx" ON "InvoiceIntake"("status", "leaseUntil");
CREATE INDEX "InvoiceIntake_projectId_createdAt_idx" ON "InvoiceIntake"("projectId", "createdAt");
