import type { Direction } from './api';

export const manualDocumentTypes: { label: string; catalog: string; direction?: Direction }[] = [
  { label: 'Incoming invoice', catalog: 'supplier-invoices' },
  { label: 'Outgoing invoice', catalog: 'sales-invoices' },
  { label: 'Purchase order to supplier', catalog: 'purchase-orders', direction: 'OUTGOING' },
  { label: 'Purchase order from customer', catalog: 'purchase-orders', direction: 'INCOMING' },
  { label: 'Quotation from supplier', catalog: 'quotations', direction: 'INCOMING' },
  { label: 'Quotation to customer', catalog: 'quotations', direction: 'OUTGOING' },
  { label: 'Sales order', catalog: 'sales-orders' },
  { label: 'Delivery order', catalog: 'delivery-orders' },
  { label: 'Goods received note', catalog: 'goods-received' },
  { label: 'Purchase requisition', catalog: 'requisitions' },
  { label: 'Customer payment', catalog: 'customer-payments' },
  { label: 'Supplier payment', catalog: 'supplier-payments' },
  { label: 'Expense', catalog: 'expenses' },
];

export function manualDocumentUrl(type: typeof manualDocumentTypes[number], projectId = '') {
  const params = new URLSearchParams({ catalog: type.catalog });
  if (type.direction) params.set('direction', type.direction);
  if (projectId) params.set('projectId', projectId);
  return '/documents/new?' + params;
}

export function selectedDirection(value: string | null): Direction | undefined {
  return value === 'INCOMING' || value === 'OUTGOING' ? value : undefined;
}
