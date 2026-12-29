import test from 'node:test';
import assert from 'node:assert/strict';
import { manualDocumentTypes, manualDocumentUrl, selectedDirection } from '../web/src/manual-document-types';

test('manual document choices lead to the matching creation forms and preserve project', () => {
  const expected: Record<string, [string, string | null]> = {
    'Incoming invoice': ['supplier-invoices', null], 'Outgoing invoice': ['sales-invoices', null],
    'Purchase order to supplier': ['purchase-orders', 'OUTGOING'], 'Purchase order from customer': ['purchase-orders', 'INCOMING'],
    'Quotation from supplier': ['quotations', 'INCOMING'], 'Quotation to customer': ['quotations', 'OUTGOING'],
    'Sales order': ['sales-orders', null], 'Delivery order': ['delivery-orders', null],
    'Goods received note': ['goods-received', null], 'Purchase requisition': ['requisitions', null],
    'Customer payment': ['customer-payments', null], 'Supplier payment': ['supplier-payments', null], 'Expense': ['expenses', null],
  };
  assert.equal(manualDocumentTypes.length, Object.keys(expected).length);
  for (const type of manualDocumentTypes) {
    const url = new URL(manualDocumentUrl(type, 'project-1'), 'http://localhost');
    assert.equal(url.pathname, '/documents/new');
    assert.deepEqual([url.searchParams.get('catalog'), url.searchParams.get('direction')], expected[type.label]);
    assert.equal(url.searchParams.get('projectId'), 'project-1');
  }
  assert.equal(selectedDirection('INCOMING'), 'INCOMING');
  assert.equal(selectedDirection('OUTGOING'), 'OUTGOING');
  assert.equal(selectedDirection('invalid'), undefined);
});
