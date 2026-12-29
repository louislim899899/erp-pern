import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPrefix,parseDump } from '../tools/phpmyadmin';
import { mapLegacy } from '../tools/legacy-map';

test('a prefixed phpMyAdmin dump preserves source amounts and linked accounting records',()=>{
  const raw=readFileSync('test/fixtures/phpmyadmin-sample.sql','utf8');
  const tables=parseDump(raw),prefix=detectPrefix(tables);
  assert.equal(prefix,'e_');
  const mapped=mapLegacy(tables,prefix,'test');
  const invoice=mapped.documents.find(d=>d.number==='INV-LEGACY-57')!;
  const order=mapped.documents.find(d=>d.number==='PO-LEGACY-29')!;
  assert.equal(mapped.companies[0].name,"Test Electrical Supply; O'Connor");
  assert.equal(invoice.total?.toString(),'2500.1');
  assert.equal(invoice.legacyTotal,'2500.10');
  assert.equal(invoice.status,'APPROVED');
  assert.equal(invoice.notes,'Containment; Level 12\nChecked');
  assert.equal(mapped.lines[0].amount?.toString(),'2500.1');
  assert.equal(mapped.lines[0].documentId,invoice.id);
  assert.deepEqual(mapped.docSources,[{id:invoice.id,sourceId:order.id}]);
  assert.equal(mapped.parents.length,1);
  assert.deepEqual(mapped.jobDocuments.map(r=>r.groupNo),[0,2]);
  assert.equal(mapped.attachments[0].attachment.documentId,invoice.id);
  assert.equal(mapped.attachments[0].filename,'legacy-invoice.pdf');
  assert.equal(mapped.documents.find(d=>d.number==='INV-ARCHIVED-58')?.archived,true);
  assert.equal(mapped.movements[1].quantity.toString(),'5');
  assert.equal(mapped.approvals[0].actor,'Test Reviewer');
});

test('pre-rename purchase order tables become invoices and their line IDs remain linked',()=>{
  const data=parseDump("INSERT INTO p_purchase_order (id,invoice_no,invoice_date,total) VALUES (2,'LV-2','2022-07-30',17.5);"+
    "INSERT INTO p_purchase_order_item_map (id,purchase_order_id,quantity,unit_price,amount) VALUES(5,2,7,2.5,17.5);");
  const migrated=mapLegacy(data,detectPrefix(data),'old');
  assert.equal(migrated.preRename,true);
  assert.equal(migrated.documents[0].kind,'INVOICE');
  assert.equal(migrated.documents[0].number,'LV-2');
  assert.equal(migrated.lines[0].documentId,migrated.documents[0].id);
});

test('truncated or underspecified SQL fails instead of dropping values',()=>{
  assert.throws(()=>parseDump("INSERT INTO p_project VALUES (1,'Work');"),/Missing column names/);
  assert.throws(()=>parseDump("INSERT INTO p_project (id,name) VALUES (1);"),/Column count/);
  assert.throws(()=>parseDump("INSERT INTO p_project (id,name) VALUES (1,'Work"),/quoted value/);
});
