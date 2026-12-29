import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDocument } from '../api/src/commercial';
import { requireBalanced } from '../api/src/finance';

test('line prices round to cents before invoice adjustments',()=>{
  const result=calculateDocument({
    lines:[{description:'Electrical test',quantity:'3',unitPrice:'0.335'}],
    shipping:'5.00',tax:'0.03',deposit:'2.00',discount:'1.00',
  });
  assert.equal(result.subtotal.toFixed(2),'1.01');
  assert.equal(result.total.toFixed(2),'3.04');
});
test('a journal requires matching debits and credits with exactly one side per line',()=>{
  assert.equal(requireBalanced([{debit:'1.02',credit:'0'},{debit:'0',credit:'1.02'}]).toFixed(2),'1.02');
  assert.throws(()=>requireBalanced([{debit:'1.02',credit:'0'},{debit:'0',credit:'1.01'}]));
  assert.throws(()=>requireBalanced([{debit:'1.02',credit:'1.02'}]));
});

test('legacy paid invoices contribute opening settlement without creating a payment row',async ()=>{
  const { openingSettlement }=await import('../api/src/settlement');
  const { Prisma }=await import('@prisma/client');
  const invoice={legacyKey:'fixture:invoice:3',legacyStatus:'Paid',total:new Prisma.Decimal('152.09')};
  assert.equal(openingSettlement(invoice).toFixed(2),'152.09');
  assert.equal(openingSettlement({...invoice,legacyStatus:'Pending'}).toFixed(2),'0.00');
  assert.equal(openingSettlement({...invoice,legacyKey:null}).toFixed(2),'0.00');
});
