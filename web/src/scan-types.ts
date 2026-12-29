import type { Direction, Kind } from './api';

export const scanTypes: { label: string; singular: string; kind: Kind; direction: Direction; party: 'Supplier' | 'Customer' }[] = [
  { label:'Incoming invoices', singular:'incoming invoice', kind:'INVOICE', direction:'INCOMING', party:'Supplier' },
  { label:'Outgoing invoices', singular:'outgoing invoice', kind:'INVOICE', direction:'OUTGOING', party:'Customer' },
  { label:'Purchase orders to suppliers', singular:'purchase order', kind:'PURCHASE_ORDER', direction:'OUTGOING', party:'Supplier' },
  { label:'Purchase orders from customers', singular:'purchase order', kind:'PURCHASE_ORDER', direction:'INCOMING', party:'Customer' },
  { label:'Quotations from suppliers', singular:'quotation', kind:'QUOTATION', direction:'INCOMING', party:'Supplier' },
  { label:'Quotations to customers', singular:'quotation', kind:'QUOTATION', direction:'OUTGOING', party:'Customer' },
  { label:'Sales orders', singular:'sales order', kind:'SALES_ORDER', direction:'OUTGOING', party:'Customer' },
  { label:'Delivery orders', singular:'delivery order', kind:'DELIVERY_ORDER', direction:'OUTGOING', party:'Customer' },
  { label:'Goods received notes', singular:'goods received note', kind:'GOODS_RECEIPT', direction:'INCOMING', party:'Supplier' },
  { label:'Purchase requisitions', singular:'purchase requisition', kind:'REQUISITION', direction:'OUTGOING', party:'Supplier' },
  { label:'Expenses', singular:'expense', kind:'EXPENSE', direction:'OUTGOING', party:'Supplier' },
];
export const scanType = (kind?: string | null, direction?: string | null) => scanTypes.find(x => x.kind === kind && x.direction === direction) ?? scanTypes[0];
export const scanUrl = (kind: string, direction: string) => '/invoice-intake?'+new URLSearchParams({kind,direction});
