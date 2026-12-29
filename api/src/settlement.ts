import { Prisma } from '@prisma/client';

export function openingSettlement(invoice: {
  legacyKey: string | null;
  legacyStatus: string | null;
  total: Prisma.Decimal | null;
}) {
  if (invoice.legacyKey && /^paid$/i.test(invoice.legacyStatus?.trim() ?? '') && invoice.total?.gt(0)) {
    return invoice.total;
  }
  return new Prisma.Decimal(0);
}
