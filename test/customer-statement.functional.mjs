import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function verifyCustomerStatements(request, imported, nonce) {
  const post=(path, body)=>request(path,{method:'POST',body,expected:201});
  const register='/companies/'+imported.companyId+'/statement';
  const document=(number,kind,direction,date,total,sourceId,companyId=imported.companyId)=>post('/documents',{
    number:number+'-'+nonce,kind,direction,date,sourceId,companyId,projectId:imported.projectId,
    lines:[{description:'Statement verification',quantity:'1',unitPrice:total}],
  });
  async function approve(draft) {
    const path='/documents/'+draft.id;
    const pending=await post(path+'/submit',{version:draft.version});
    return post(path+'/approve',{version:pending.version});
  }

  const invoice=await approve(await document('SALE','INVOICE','OUTGOING','2026-12-10','100.25'));
  const postedPayment=await approve(await document('CASH','PAYMENT','INCOMING','2026-12-12','30.10',invoice.id));
  await approve(await document('LATER','PAYMENT','INCOMING','2026-12-21','20.05',invoice.id));
  await document('DRAFT-PAYMENT','PAYMENT','INCOMING','2026-12-13','3.00',invoice.id);
  const reversed=await approve(await document('REVERSED','PAYMENT','INCOMING','2026-12-14','5.00',invoice.id));
  await post('/documents/'+reversed.id+'/void',{version:reversed.version,note:'Fixture reversal'});
  await document('DRAFT-INVOICE','INVOICE','OUTGOING','2026-12-14','400.00');
  const another=await post('/companies',{name:'Other customer '+nonce,category:'Customer'});
  await approve(await document('OTHER','INVOICE','OUTGOING','2026-12-12','300.00',undefined,another.id));

  const cutoff=await request(register+'?through=2026-12-12');
  assert.equal(cutoff.customer.id,imported.companyId);
  assert.equal(cutoff.through,'2026-12-12');
  assert.deepEqual(cutoff.rows.map(row=>row.number),[invoice.number,'INV-LEGACY-PAID-59']);
  assert.deepEqual(cutoff.summary,{invoiced:'440.85',settled:'370.7',balance:'70.15',unknownTotals:0});
  const sale=cutoff.rows[0];
  assert.equal(sale.balance,'70.15');
  assert.deepEqual(sale.payments.map(payment=>payment.id),[postedPayment.id]);
  assert.equal(cutoff.rows[1].legacySettlement,'340.6');
  assert.equal(cutoff.rows[1].balance,'0');
  assert.deepEqual(cutoff.rows[1].payments,[]);

  const current=await request(register);
  assert.deepEqual(current.summary,{invoiced:'440.85',settled:'390.75',balance:'50.1',unknownTotals:1});
  assert.equal(current.rows.find(row=>row.number==='INV-LEGACY-UNDATED-60').balance,null);
  const empty=await request(register+'?through=2024-01-01');
  assert.deepEqual(empty.rows,[]);
  assert.deepEqual(empty.summary,{invoiced:'0',settled:'0',balance:'0',unknownTotals:0});
  const aged=await request(register+'?through=2026-12-11');
  assert.equal(aged.rows[0].settled,'0');
  assert.equal(aged.summary.balance,'100.25');
  await request(register+'?through=2026-02-29',{expected:400});
  await request('/companies/'+randomUUID()+'/statement',{expected:404});
  const supplier=await post('/companies',{name:'Statement supplier '+nonce,category:'Supplier'});
  await request('/companies/'+supplier.id+'/statement',{expected:404});
}

export async function verifyStatementAccess(request, companyId) {
  await request('/companies/'+companyId+'/statement',{expected:403});
  console.log('Passed Customer Statements functional tests for invoice scope, payments, cutoff dates, legacy balances, and role access.');
}
