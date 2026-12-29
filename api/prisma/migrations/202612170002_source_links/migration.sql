ALTER TABLE "StockMovement" ADD COLUMN "documentId" TEXT;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_documentId_fkey"
FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "StockMovement_documentId_idx" ON "StockMovement"("documentId");

ALTER TABLE "Journal" ADD COLUMN "sourceId" TEXT;
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_sourceId_fkey"
FOREIGN KEY ("sourceId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Journal_sourceId_key" ON "Journal"("sourceId");
