import assert from 'node:assert/strict';
import { verifyWorkforce, verifyWorkforceAccess } from './workforce.functional.mjs';
import { verifyCustomerStatements, verifyStatementAccess } from './customer-statement.functional.mjs';

const origin=process.env.WEB_ORIGIN;
const email=process.env.POWERLIGHT_ADMIN_EMAIL;
const password=process.env.POWERLIGHT_ADMIN_PASSWORD;
if(!origin||!email||!password)throw new Error('Use the dedicated smoke test database and its administrator credentials.');
let cookie='';
async function request(path,{method='GET',body,expected=200,csrf=true,type='json'}={}){
  const headers={};
  if(cookie)headers.cookie=cookie;
  if(csrf)headers['X-Powerlight-Request']='1';
  if(body&&!(body instanceof FormData))headers['Content-Type']='application/json';
  const res=await fetch(origin+'/api/v1'+path,{method,headers,body:body instanceof FormData?body:body?JSON.stringify(body):undefined});
  const content=type==='json'&&res.status!==204?await res.json():await res.text();
  assert.equal(res.status,expected,method+' '+path+' '+JSON.stringify(content).slice(0,400));
  const next=res.headers.get('set-cookie');
  if(next)cookie=next.split(';')[0];
  return content;
}
await request('/health');
await request('/projects',{expected:401});
await request('/auth/login',{method:'POST',body:{email,password},expected:403,csrf:false});
await request('/auth/login',{method:'POST',body:{email,password}});
const found=await request('/documents?search=INV-LEGACY-57');
assert.equal(found.total,1);
const imported=await request('/documents/'+found.items[0].id);
assert.equal(imported.total,'2500.1');
assert.equal(imported.legacyTotal,'2500.10');
assert.equal(imported.status,'APPROVED');
assert.equal(imported.source.number,'PO-LEGACY-29');
assert.equal(imported.approvals[0].actor,'Test Reviewer');
assert.equal(imported.lines[0].description,'GI conduit, heavy duty');
assert.ok(imported.jobs.some(j=>j.groupNo===2));
assert.ok(imported.attachments[0].name==='INV-LEGACY-57.pdf');
if(process.env.POWERLIGHT_SMOKE_FILES==='1'){
  assert.equal(imported.attachments[0].available,true);
  assert.match(await request('/attachments/'+imported.attachments[0].id+'/download',{type:'text'}),/^%PDF/);
}
const project=await request('/projects/'+imported.projectId);
assert.ok(Number(project.supplierBills)>=2500.10);
assert.equal(project.jobs.find(j=>j.boq==='1.1').parentId,project.jobs.find(j=>j.boq==='1.0').id);
assert.equal((await request('/documents?archived=true&search=INV-ARCHIVED-58')).total,1);
assert.ok((await request('/imports')).some(i=>i.source==='fixture'));
const register=await request('/documents/export?search=INV-LEGACY-57',{type:'text'});
assert.match(register,/INV-LEGACY-57/);
const data={
  number:'SMOKE-'+Date.now(),kind:'INVOICE',direction:'INCOMING',projectId:imported.projectId,companyId:imported.companyId,
  date:'2026-12-17',lines:[{description:'Cable installation',quantity:'4',unitPrice:'14.313'}],tax:'1.00',
};
const checkDocument=(doc,excludeId)=>'/documents/check-number?'+new URLSearchParams({number:doc.number,companyId:doc.companyId,kind:doc.kind,direction:doc.direction,...(excludeId?{excludeId}:{})});
assert.equal((await request(checkDocument(data))).exists,false);
const projectCheck=(reference,excludeId)=>'/projects/check-reference?'+new URLSearchParams({reference,...(excludeId?{excludeId}:{})});
assert.equal((await request(projectCheck(project.reference))).exists,true);
assert.equal((await request(projectCheck(project.reference,project.id))).exists,false);
assert.equal((await request(projectCheck('UNUSED-'+Date.now()))).exists,false);
const created=await request('/documents',{method:'POST',body:data,expected:201});
assert.equal((await request(checkDocument({...data,number:data.number.toLowerCase()}))).exists,true);
assert.equal((await request(checkDocument(data,created.id))).exists,false);
assert.equal((await request(checkDocument({...data,direction:'OUTGOING'}))).exists,false);
assert.equal((await request(checkDocument({...data,kind:'QUOTATION'}))).exists,false);
assert.equal(created.total,'58.25');
await request('/documents',{method:'POST',body:data,expected:409});
const parallelProject={reference:'CONCURRENT-'+Date.now(),name:'Concurrent project',status:'Pending'};
const concurrentProjects=await Promise.all([1,2].map(()=>fetch(origin+'/api/v1/projects',{method:'POST',headers:{cookie,'X-Powerlight-Request':'1','Content-Type':'application/json'},body:JSON.stringify(parallelProject)})));
assert.deepEqual(concurrentProjects.map(response=>response.status).sort(),[201,409]);
const parallelDoc={...data,number:'CONCURRENT-'+Date.now()};
const concurrentDocuments=await Promise.all([1,2].map(()=>fetch(origin+'/api/v1/documents',{method:'POST',headers:{cookie,'X-Powerlight-Request':'1','Content-Type':'application/json'},body:JSON.stringify(parallelDoc)})));
assert.deepEqual(concurrentDocuments.map(response=>response.status).sort(),[201,409]);
const sent=await request('/documents/'+created.id+'/submit',{method:'POST',body:{version:created.version},expected:201});
assert.equal(sent.status,'PENDING_APPROVAL');
const approval=await request('/documents/'+created.id+'/approve',{method:'POST',body:{version:sent.version},expected:201});
assert.equal(approval.status,'APPROVED');
await request('/documents/'+created.id+'/approve',{method:'POST',body:{version:sent.version},expected:409});
const file=new FormData();
file.append('file',new Blob(['%PDF-1.4\nSynthetic test file'],{type:'application/pdf'}),'work-summary.pdf');
const uploaded=await request('/documents/'+created.id+'/attachments',{method:'POST',body:file,expected:201});
assert.match(await request('/attachments/'+uploaded.id+'/download',{type:'text'}),/^%PDF-1\.4/);
const nonce=Date.now().toString();
const uploads=new FormData();
uploads.append('files',new Blob(['%PDF-1.4\nInvoice fixture one'],{type:'application/pdf'}),'one.pdf');
uploads.append('files',new Blob(['%PDF-1.4\nInvoice fixture two'],{type:'application/pdf'}),'two.pdf');
uploads.append('projectId',imported.projectId);
const batches=await request('/invoice-intake',{method:'POST',body:uploads,expected:201});
assert.equal(batches.length,2);
const repeated=new FormData();
repeated.append('files',new Blob(['%PDF-1.4\nInvoice fixture one'],{type:'application/pdf'}),'duplicate.pdf');
await request('/invoice-intake',{method:'POST',body:repeated,expected:409});
let scans=[];
for(let attempt=0;attempt<40;attempt++){
  scans=await Promise.all(batches.map(row=>request('/invoice-intake/'+row.id)));
  if(scans.every(row=>row.status==='REVIEW'))break;
  await new Promise(resolve=>setTimeout(resolve,250));
}
assert.ok(scans.every(row=>row.status==='REVIEW'));
assert.equal(scans[0].result.supplier.name,'Fixture Supplier');
const {PrismaClient}=await import('@prisma/client');
const verifyDb=new PrismaClient();
await verifyDb.invoiceIntake.update({where:{id:scans[1].id},data:{status:'PROCESSING',leaseUntil:new Date(0)}});
await verifyDb.$disconnect();
for(let attempt=0;attempt<40;attempt++){
  scans[1]=await request('/invoice-intake/'+scans[1].id);
  if(scans[1].status==='REVIEW')break;
  await new Promise(resolve=>setTimeout(resolve,250));
}
assert.equal(scans[1].status,'REVIEW','Expired processing lease must recover');
const scanSupplier=await request('/companies',{method:'POST',expected:201,body:{name:'Scan supplier '+nonce,category:'Supplier',notes:'Registration: fixture'}});
const scanProject=await request('/projects',{method:'POST',expected:201,body:{reference:'SCAN-PROJECT-'+nonce,name:'Scan project',status:'Pending'}});
const scanData={kind:'INVOICE',direction:'INCOMING',number:'SCAN-'+nonce,date:'2026-12-17',companyId:scanSupplier.id,projectId:scanProject.id,lines:[{description:'Fixture cable',quantity:'2',unitPrice:'12.50'}],tax:'0'};
await request('/invoice-intake/'+scans[0].id+'/convert',{method:'POST',expected:400,body:{version:scans[0].version,document:scanData,reviewedAmounts:{lines:['24.99'],subtotal:'24.99',total:'24.99'}}});
const invoiceFromScan=await request('/invoice-intake/'+scans[0].id+'/convert',{method:'POST',expected:201,body:{version:scans[0].version,document:scanData,reviewedAmounts:{lines:['25.00'],subtotal:'25.00',total:'25.00'}}});
assert.equal(invoiceFromScan.total,'25');
const storedScan=await request('/invoice-intake/'+scans[0].id);
assert.equal(storedScan.documentId,invoiceFromScan.id);
const storedInvoice=await request('/documents/'+invoiceFromScan.id);
assert.equal(storedInvoice.lines[0].description,'Fixture cable');
assert.equal(storedInvoice.companyId,scanSupplier.id);
assert.equal(storedInvoice.projectId,scanProject.id);
assert.equal(storedInvoice.lines[0].amount,'25');
assert.equal(storedInvoice.attachments.length,1);
const conversionPayload={version:scans[1].version,document:{...scanData,number:'SCAN-SECOND-'+nonce}};
const simultaneous=await Promise.all([1,2].map(()=>fetch(origin+'/api/v1/invoice-intake/'+scans[1].id+'/convert',{method:'POST',headers:{cookie,'X-Powerlight-Request':'1','Content-Type':'application/json'},body:JSON.stringify(conversionPayload)})));
assert.deepEqual(simultaneous.map(response=>response.status).sort(),[201,409]);
const secondInvoice=await simultaneous.find(response=>response.status===201).json();
assert.equal((await request('/documents/'+secondInvoice.id)).lines[0].description,'Fixture cable');
assert.equal((await request('/invoice-intake/'+scans[1].id)).documentId,secondInvoice.id);
assert.match(await request('/attachments/'+storedInvoice.attachments[0].id+'/download',{type:'text'}),/^%PDF/);
await request('/invoice-intake/'+scans[0].id+'/convert',{method:'POST',expected:409,body:{version:scans[0].version,document:scanData}});
console.log('Passed multiple invoice upload, extraction, database conversion and attachment functional checks.');
const typedUploads=new FormData();
typedUploads.append('kind','PURCHASE_ORDER'); typedUploads.append('direction','OUTGOING');
typedUploads.append('files',new Blob(['%PDF-1.4\nPurchase order fixture A'],{type:'application/pdf'}),'po-a.pdf');
typedUploads.append('files',new Blob(['%PDF-1.4\nPurchase order fixture B'],{type:'application/pdf'}),'po-b.pdf');
const typedBatch=await request('/invoice-intake',{method:'POST',body:typedUploads,expected:201});
assert.equal(typedBatch.length,2); assert.ok(typedBatch.every(row=>row.kind==='PURCHASE_ORDER'&&row.direction==='OUTGOING'));
let typedScans=[];
for(let attempt=0;attempt<60;attempt++) { typedScans=await Promise.all(typedBatch.map(row=>request('/invoice-intake/'+row.id))); if(typedScans.every(row=>row.status==='REVIEW'))break; await new Promise(resolve=>setTimeout(resolve,250)); }
assert.ok(typedScans.every(row=>row.status==='REVIEW'));
const filtered=await request('/invoice-intake?kind=PURCHASE_ORDER&direction=OUTGOING');
assert.ok(typedBatch.every(row=>filtered.some(item=>item.id===row.id)));
assert.ok(!filtered.some(row=>row.id===scans[0].id));
const purchaseData={...scanData,kind:'PURCHASE_ORDER',direction:'OUTGOING',number:'SCAN-PO-'+nonce};
await request('/invoice-intake/'+typedScans[0].id+'/convert',{method:'POST',expected:400,body:{version:typedScans[0].version,document:scanData}});
const purchaseDraft=await request('/invoice-intake/'+typedScans[0].id+'/convert',{method:'POST',expected:201,body:{version:typedScans[0].version,document:purchaseData}});
const storedPurchase=await request('/documents/'+purchaseDraft.id);
assert.equal(storedPurchase.kind,'PURCHASE_ORDER'); assert.equal(storedPurchase.direction,'OUTGOING'); assert.equal(storedPurchase.attachments.length,1);
console.log('Passed typed multiple document upload, filtered inbox, type enforcement and conversion checks.');

const debit=await request('/finance/accounts',{method:'POST',body:{code:'T'+nonce+'1',name:'Verification expense',type:'EXPENSE'},expected:201});
const credit=await request('/finance/accounts',{method:'POST',body:{code:'T'+nonce+'2',name:'Verification payable',type:'LIABILITY'},expected:201});
const journal=await request('/finance/journals',{method:'POST',expected:201,body:{
  reference:'JE-'+nonce,date:'2026-12-17',memo:'Fixture invoice journal',sourceId:created.id,
  lines:[{accountId:debit.id,debit:'58.25',credit:'0'},{accountId:credit.id,debit:'0',credit:'58.25'}],
}});
await request('/finance/journals/'+journal.id+'/post',{method:'POST',expected:201});
assert.equal((await request('/finance/trial')).find(r=>r.id===debit.id).debit,'58.25');
assert.equal((await request('/finance/balances?direction=INCOMING')).find(r=>r.id===created.id).balance,'58.25');

const product=(await request('/inventory/products?search=GI-25'))[0];
assert.equal((await request('/inventory/balances')).find(r=>r.product?.id===product.id&&r.warehouse?.name==='Legacy inventory · fixture').quantity,'21');
const first=await request('/inventory/warehouses',{method:'POST',expected:201,body:{name:'Test store '+nonce}});
const second=await request('/inventory/warehouses',{method:'POST',expected:201,body:{name:'Test destination '+nonce}});
const grn=await request('/documents',{method:'POST',expected:201,body:{
  ...data,number:'GRN-'+nonce,kind:'GOODS_RECEIPT',sourceId:imported.source.id,
}});
const grnPending=await request('/documents/'+grn.id+'/submit',{method:'POST',expected:201,body:{version:grn.version}});
await request('/documents/'+grn.id+'/approve',{method:'POST',expected:201,body:{version:grnPending.version}});
await request('/inventory/movements',{method:'POST',expected:201,body:{
  productId:product.id,warehouseId:first.id,quantity:'10',kind:'Receipt',date:'2026-12-17',documentId:grn.id,
}});
await request('/inventory/movements',{method:'POST',expected:201,body:{
  productId:product.id,warehouseId:first.id,toWarehouseId:second.id,quantity:'4',kind:'Transfer',date:'2026-12-17',
}});
assert.equal((await request('/inventory/balances')).find(r=>r.warehouse?.id===first.id).quantity,'6');
assert.ok((await request('/inventory/movements')).some(r=>r.document?.id===grn.id));
await verifyWorkforce(request,nonce);
await verifyCustomerStatements(request,imported,nonce);
const clerkEmail='clerk-'+nonce+'@powerlight.example';
const clerk=await request('/users',{method:'POST',expected:201,body:{name:'Verification clerk',email:clerkEmail,password,role:'CLERK'}});
const adminCookie=cookie;
await request('/auth/login',{method:'POST',body:{email:clerkEmail,password}});
await request('/documents/'+imported.id,{expected:404});
await request('/attachments/'+uploaded.id+'/download',{expected:404});
const clerkCookie=cookie;
cookie=adminCookie;
await request('/projects/'+imported.projectId+'/members',{method:'PATCH',body:{userIds:[clerk.id]}});
cookie=clerkCookie;
await request('/documents/'+imported.id);
await request('/attachments/'+uploaded.id+'/download',{type:'text'});
await request('/finance/trial',{expected:403});
await verifyWorkforceAccess(request);
await request('/invoice-intake/'+scans[0].id,{expected:404});
await verifyStatementAccess(request,imported.companyId);
await request('/auth/logout',{method:'POST',expected:204});
await request('/documents/'+created.id,{expected:401});
const html=await fetch(origin+'/');
assert.match(await html.text(),/<title>Powerlight ERP<\/title>/);
console.log('Passed PostgreSQL/API smoke checks for imported records, BOQ, approval, finance, inventory, staff records, payroll, archived records, CSV, exact invoice totals, files and sign-out.');
