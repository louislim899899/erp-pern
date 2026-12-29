import { createHash } from 'node:crypto';
import { Prisma, type Direction, type DocumentKind, type DocumentStatus } from '@prisma/client';
import type { LegacyRow, MysqlDump } from './phpmyadmin';

export const stableId=(key:string)=>{
  const bytes=createHash('sha256').update(key).digest().subarray(0,16);
  bytes[6]=(bytes[6]&15)|80;
  bytes[8]=(bytes[8]&63)|128;
  const hex=bytes.toString('hex');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
};

const tidy=(value?:string|null)=>value?.replace(/\0/g,'').trim()||null;
const removed=(r:LegacyRow)=>/^(1|true|b'1')$/i.test(r.is_deleted??'');
const truth=(value?:string|null)=>/^(1|true|b'1')$/i.test(value??'');
const stamp=(s?:string|null)=>{
  if(!s||s.startsWith('0000-00-00'))return null;
  const value=new Date(/^\d{4}-\d{2}-\d{2}$/.test(s)?s+'T00:00:00Z':s.replace(' ','T')+(/(?:Z|[+-]\d\d:\d\d)$/.test(s)?'':'+08:00'));
  return Number.isFinite(+value)?value:null;
};
const calendar=(s?:string|null)=>{
  const date=s?.slice(0,10);
  if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.startsWith('0000'))return null;
  const d=new Date(date+'T00:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===date?d:null;
};
const amount=(s?:string|null,places=2)=>{
  if(!s||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s))return null;
  const n=new Prisma.Decimal(s).toDecimalPlaces(places,Prisma.Decimal.ROUND_HALF_UP);
  if(!n.isFinite()||n.abs().gte('1e'+(20-places)))throw new Error('An exported decimal exceeds the supported magnitude. Review the source export before importing.');
  return n;
};
const indexed=(rows:LegacyRow[],table:string)=>{
  const map=new Map<string,LegacyRow>();
  for(const row of rows){
    if(!row.id||!/^\d+$/.test(row.id))throw new Error('Invalid or missing row ID in '+table+'.');
    if(map.has(row.id))throw new Error('Duplicate ID in '+table+' · '+row.id+'.');
    map.set(row.id,row);
  }
  return map;
};

export function mapLegacy(tables:MysqlDump,prefix:string,source:string) {
  const selected=new Set<string>();
  const get=(name:string)=>{
    const table=tables.get(prefix+name);
    if(table)selected.add(prefix+name);
    return table?.rows??[];
  };
  const key=(table:string,value:string)=>source+':'+prefix+table+':'+value;
  const issues:Record<string,number>={};
  const issue=(code:string)=>{issues[code]=(issues[code]??0)+1;};
  const actors=indexed(get('user'),'user');
  const actor=(old?:string|null)=>{
    const row=old?actors.get(old):undefined;
    return row ? tidy([row.first_name,row.last_name].filter(Boolean).join(' '))||tidy(row.username)||'Legacy user '+old : old?'Legacy user '+old:null;
  };
  const companiesSource=indexed(get('company'),'company');
  const projectsSource=indexed(get('project'),'project');
  const jobsSource=indexed(get('job'),'job');
  const categories=indexed(get('company_category'),'company_category');
  const productsSource=indexed(get('item'),'item');
  const oldTo=(map:Map<string,LegacyRow>,table:string,value?:string|null)=>{
    if(!value)return null;
    if(map.has(value))return stableId(key(table,value));
    issue('missing '+table+' reference');
    return null;
  };
  const companies:Prisma.CompanyCreateManyInput[]=[...companiesSource].map(([old,r])=>({
    id:stableId(key('company',old)),legacyKey:key('company',old),
    name:tidy(r.name)||'Legacy company '+old,category:'Both',email:tidy(r.email),phone:tidy(r.tel||r.phone),
    address:tidy([r.address,r.city,r.postcode].filter(Boolean).join(', ')),
    notes:tidy([r.remark,r.category_id?categories.get(r.category_id)?.name:null].filter(Boolean).join('\n')),
    archived:removed(r),createdAt:stamp(r.created_at)??undefined,
  }));
  const projects:Prisma.ProjectCreateManyInput[]=[...projectsSource].map(([old,r])=>({
    id:stableId(key('project',old)),legacyKey:key('project',old),
    reference:tidy(r.project_no)||'Legacy project '+old,name:tidy(r.name)||tidy(r.project_no)||'Legacy project '+old,
    companyId:oldTo(companiesSource,'company',r.company_id),value:amount(r.value),startDate:calendar(r.start),endDate:calendar(r.end),
    status:/^on going$/i.test(r.status??'')?'In progress':tidy(r.status)||'Pending',
    address:tidy([r.address,r.city,r.postcode].filter(Boolean).join(', ')),description:tidy(r.description),
    archived:removed(r),createdAt:stamp(r.created_at)??undefined,
  }));
  const costs:Prisma.ProjectCostCreateManyInput[]=[...indexed(get('project_cost'),'project_cost')].map(([old,r])=>({
    id:stableId(key('project_cost',old)),legacyKey:key('project_cost',old),
    projectId:oldTo(projectsSource,'project',r.project_id),name:tidy(r.name)||'Legacy cost '+old,
    description:tidy(r.description),amount:amount(r.amount),archived:removed(r),
  }));

  const jobs:Prisma.JobCreateManyInput[]=[...jobsSource].map(([old,r])=>({
    id:stableId(key('job',old)),legacyKey:key('job',old),
    projectId:oldTo(projectsSource,'project',r.project_id),name:tidy(r.name)||tidy(r.job_reference_no)||'Legacy job '+old,
    reference:tidy(r.job_reference_no),boq:tidy(r.boq),unit:tidy(r.uom),description:tidy(r.description),
    quantity:amount(r.quantity,6),cost:amount(r.cost),claimed:amount(r.total_claimed),archived:removed(r),
    status:/^on going$/i.test(r.status??'')?'In progress':tidy(r.status)||'Pending',
    progress:Number.isFinite(Number(r.percent_complete))?Math.max(0,Math.min(100,Number(r.percent_complete))):0,
  }));
  const tree=new Map<string,string>();
  for(const r of [...get('job_map'),...get('job_relation')]){
    if(removed(r))continue;
    const child=r.job_id,parent=r.parent_job_id;
    if(!child||!parent||!jobsSource.has(child)||!jobsSource.has(parent)||jobsSource.get(child)?.project_id!==jobsSource.get(parent)?.project_id){
      issue('unresolved job parent');continue;
    }
    if(tree.has(child)){
      if(tree.get(child)!==parent)issue('multiple job parents');
      continue;
    }
    for(let cursor:string|undefined=parent;cursor;cursor=tree.get(cursor)){
      if(cursor===child){issue('cyclic job parent');break;}
      if(!tree.has(cursor)){tree.set(child,parent);break;}
    }
  }
  const parents=[...tree].map(([child,parent])=>({id:stableId(key('job',child)),parentId:stableId(key('job',parent))}));

  const orderRaw=get('purchase_order');
  const invoiceRaw=get('invoice');
  const orderColumns=tables.get(prefix+'purchase_order')?.columns??[];
  const preRename=!tables.has(prefix+'invoice')&&orderColumns.some(column=>column==='invoice_no'||column==='invoice_date');
  if(preRename)issue('pre-rename purchase_order treated as invoice');
  const byTable={
    quotation:indexed(get('quotation'),'quotation'),
    purchase_order:indexed(preRename?[]:orderRaw,'purchase_order'),
    invoice:indexed(preRename?orderRaw:invoiceRaw,'invoice'),
  };
  type Fiscal='quotation'|'purchase_order'|'invoice';
  const kinds:Record<Fiscal,DocumentKind>={quotation:'QUOTATION',purchase_order:'PURCHASE_ORDER',invoice:'INVOICE'};
  const tableFor=(t:Fiscal)=>t==='invoice'&&preRename?'purchase_order':t;
  const fiscalId=(t:Fiscal,value?:string|null)=>oldTo(byTable[t],tableFor(t),value);
  const linkStatus=new Map<string,DocumentStatus>();
  const approvals:Prisma.ApprovalCreateManyInput[]=[];
  for(const t of ['invoice','quotation'] as const){
    for(const [old,row] of indexed(get(t+'_approval'),t+'_approval')){
      const doc=fiscalId(t,row[t+'_id']);
      if(!doc){issue('unresolved approval');continue;}
      if(removed(row)){issue('deleted approval omitted');continue;}
      const approved=truth(row.is_approved);
      approvals.push({id:stableId(key(t+'_approval',old)),legacyKey:key(t+'_approval',old),
        documentId:doc,actor:actor(row.approved_by),decision:approved?'approved':'legacy approval recorded',occurredAt:stamp(row.approved_date)});
    }
  }
  [...approvals].sort((a,b)=>+(a.occurredAt??0)-+(b.occurredAt??0)).forEach(r=>{
    linkStatus.set(r.documentId,r.decision==='approved'?'APPROVED':'RECORDED');
  });
  const documents:Prisma.DocumentCreateManyInput[]=[];
  const docSources:{id:string;sourceId:string}[]=[];
  const jobDocuments=new Map<string,Prisma.JobDocumentCreateManyInput>();
  const link=(jobId:string,documentId:string,groupNo:number)=>jobDocuments.set([jobId,documentId,groupNo].join(':'),{jobId,documentId,groupNo});
  for(const t of Object.keys(byTable) as Fiscal[]){
    for(const [old,r] of byTable[t]){
      const identity=key(tableFor(t),old),id=stableId(identity);
      const legacyStatus=tidy(r.status);
      const direction:Direction=/^outgoing$/i.test(r.type??'')?'OUTGOING':/^incoming$/i.test(r.type??'')?'INCOMING':t==='purchase_order'?'OUTGOING':'INCOMING';
      if(!['incoming','outgoing'].includes((r.type??'').toLowerCase()))issue('document direction inferred');
      const state:DocumentStatus=/cancel|void/i.test(legacyStatus??'')?'VOID':linkStatus.get(id)??(/^draft$/i.test(legacyStatus??'')?'DRAFT':'RECORDED');
      const rJob=r.job_id?jobsSource.get(r.job_id):undefined;
      const sourceId=t==='invoice'&&!preRename?fiscalId('purchase_order',r.purchase_order_id):null;
      if(sourceId)docSources.push({id,sourceId});
      documents.push({
        id,legacyKey:identity,kind:kinds[t],direction,status:state,legacyStatus,
        number:tidy(r[t+'_no'])||tidy(r.purchase_order_no)||'Legacy '+t+' '+old,
        date:calendar(r[t+'_date']||r.po_date||r.created_at),
        companyId:oldTo(companiesSource,'company',r.company_id),projectId:oldTo(projectsSource,'project',r.project_id||rJob?.project_id),
        sourceReference:t==='invoice'?tidy(r.purchase_order_no):null,deliveryNumber:tidy(r.delivery_order_no),deliveryDate:calendar(r.delivery_order_date),
        shipping:amount(r.shipping)??0,discount:amount(r.discount)??0,deposit:amount(r.deposit)??0,tax:amount(r.tax)??0,
        total:amount(r.total),legacyTotal:tidy(r.total),terms:tidy(r.term),notes:tidy(r.remark),
        archived:removed(r),createdAt:stamp(r.created_at)??undefined,
      });
      const jobId=oldTo(jobsSource,'job',r.job_id);
      if(jobId)link(jobId,id,0);
    }
  }
  const detailName=preRename?'purchase_order_item_map':'invoice_item_map';
  const lineRows=get(detailName);
  const positions=new Map<string,number>();
  const subtotals=new Map<string,Prisma.Decimal>();
  const lines:Prisma.DocumentLineCreateManyInput[]=[];
  for(const [old,r] of indexed(lineRows,detailName)){
    if(removed(r)){issue('deleted invoice line omitted');continue;}
    const documentId=fiscalId('invoice',r.invoice_id||r.purchase_order_id);
    if(!documentId){issue('unresolved invoice line');continue;}
    const item=r.item_id?productsSource.get(r.item_id):undefined;
    if(r.item_id&&!item)issue('missing invoice line item');
    const qty=amount(r.quantity,6),rate=amount(r.unit_price,6);
    const total=amount(r.amount)??(qty&&rate?qty.mul(rate).toDecimalPlaces(2):null);
    const position=(positions.get(documentId)??0)+1;
    positions.set(documentId,position);
    if(total)subtotals.set(documentId,(subtotals.get(documentId)??new Prisma.Decimal(0)).plus(total));
    lines.push({id:stableId(key(detailName,old)),legacyKey:key(detailName,old),documentId,
      description:tidy(item?.description)||tidy(item?.name)||'Legacy item '+(r.item_id||old),
      quantity:qty,unitPrice:rate,amount:total,unit:tidy(item?.uom),itemCode:tidy(item?.item_no),boq:tidy(r.boq),position});
  }
  for(const doc of documents){
    const subtotal=subtotals.get(doc.id!);
    if(subtotal){
      doc.subtotal=subtotal;
      if(doc.total!=null&&!subtotal.plus(String(doc.shipping??0)).plus(String(doc.tax??0)).minus(String(doc.discount??0)).minus(String(doc.deposit??0)).eq(String(doc.total)))issue('recorded total differs from line totals');
    }
  }
  const byDocId=new Map(documents.map(doc=>[doc.id!,doc]));
  const groupTypes=indexed(get('job_transaction_group'),'job_transaction_group');
  const modelTypes:Record<string,Fiscal>={quotation:'quotation',purchaseorder:'purchase_order',invoice:'invoice'};
  const modelStem=(name?:string|null)=>(name??'').split('\\').pop()?.toLowerCase().replace(/_/g,'')||'';
  for(const r of get('job_transaction')){
    if(removed(r))continue;
    const t=modelTypes[modelStem(groupTypes.get(r.transaction_group_id??'')?.model_class)]??
      (r.transaction_group_id==='1'?'quotation':r.transaction_group_id==='2'?'purchase_order':r.transaction_group_id==='3'?'invoice':null);
    const jobId=oldTo(jobsSource,'job',r.job_id);
    const documentId=t?fiscalId(t,r.model_id):null;
    if(!jobId||!documentId){issue('unresolved job transaction');continue;}
    const jobProject=oldTo(projectsSource,'project',jobsSource.get(r.job_id??'')?.project_id);
    const doc=byDocId.get(documentId);
    if(doc&&jobProject){
      if(!doc.projectId)doc.projectId=jobProject;
      else if(doc.projectId!==jobProject){issue('cross-project job transaction omitted');continue;}
    }
    const rawGroup=Number(r.group_no);
    link(jobId,documentId,Number.isInteger(rawGroup)&&rawGroup>0&&rawGroup<2147483648?rawGroup:0);
  }

  const products:Prisma.ProductCreateManyInput[]=[...productsSource].map(([old,r])=>({
    id:stableId(key('item',old)),legacyKey:key('item',old),code:tidy(r.item_no)||'LEGACY-'+old,
    name:tidy(r.name)||tidy(r.description)||'Legacy item '+old,unit:tidy(r.uom),description:tidy(r.description),archived:removed(r),
  }));
  const warehouseId=stableId(key('warehouse','legacy'));
  const movements:Prisma.StockMovementCreateManyInput[]=[];
  const movementNet=new Map<string,Prisma.Decimal>();
  for(const [old,r] of indexed(get('item_inventory_history'),'item_inventory_history')){
    if(removed(r))continue;
    const productId=oldTo(productsSource,'item',r.item_id);
    const qty=amount(r.quantity,6);
    if(!productId||!qty){issue('unresolved stock movement');continue;}
    const value=/^(out|issue)$/i.test(r.type??'')?qty.abs().negated():qty;
    movements.push({id:stableId(key('item_inventory_history',old)),legacyKey:key('item_inventory_history',old),
      productId,warehouseId,quantity:value,kind:'Legacy movement',date:calendar(r.created_at),note:tidy(r.description),reference:tidy(r.boq)});
    movementNet.set(productId,(movementNet.get(productId)??new Prisma.Decimal(0)).plus(value));
  }
  const stock=new Map<string,Prisma.Decimal>();
  for(const r of get('item_inventory')){
    if(removed(r))continue;
    const p=oldTo(productsSource,'item',r.item_id),qty=amount(r.stock,6);
    if(!p||!qty)continue;
    if(stock.has(p))issue('multiple stock snapshots aggregated');
    stock.set(p,(stock.get(p)??new Prisma.Decimal(0)).plus(qty));
  }
  for(const [productId,qty] of stock){
    const balance=qty.minus(movementNet.get(productId)??0);
    if(balance.isZero())continue;
    const legacyKey=source+':inventory-reconciliation:'+productId;
    movements.push({id:stableId(legacyKey),legacyKey,productId,warehouseId,quantity:balance,kind:'Legacy balance reconciliation',
      note:'Bridges the recorded inventory history to the source stock snapshot.'});
  }

  type LegacyFile={attachment:Prisma.AttachmentCreateManyInput;filename:string|null};
  const attachments:LegacyFile[]=[];
  const files=indexed(get('file'),'file');
  for(const [old,r] of indexed(get('file_map'),'file_map')){
    if(removed(r))continue;
    const file=files.get(r.file_id??'');
    if(!file||removed(file)){issue('missing legacy file metadata');continue;}
    const model=modelStem(r.model_class);
    const documentId=modelTypes[model]?fiscalId(modelTypes[model],r.model_id):null;
    const projectId=model==='project'?oldTo(projectsSource,'project',r.model_id):null;
    const jobId=model==='job'?oldTo(jobsSource,'job',r.model_id):null;
    if(!documentId&&!projectId&&!jobId){issue('unmapped legacy attachment owner');continue;}
    const filename=tidy(file.filename)?.split(/[/\\]/).pop()??null;
    attachments.push({filename,attachment:{id:stableId(key('file_map',old)),legacyKey:key('file_map',old),documentId,projectId,jobId,
      name:tidy(file.name)||filename||'Legacy attachment '+old,category:tidy(r.model_attribute),createdAt:stamp(file.created_at)??undefined}});
  }
  const omitted=[...tables].filter(([name,table])=>!selected.has(name)&&table.rows.length).map(([name,table])=>({table:name,rows:table.rows.length}));
  const counts={companies:companies.length,projects:projects.length,jobs:jobs.length,jobParents:parents.length,projectCosts:costs.length,
    documents:documents.length,invoiceLines:lines.length,approvals:approvals.length,jobLinks:jobDocuments.size,
    products:products.length,stockMovements:movements.length,attachmentLinks:attachments.length};
  return {companies,projects,costs,jobs,parents,documents,docSources,lines,approvals,jobDocuments:[...jobDocuments.values()],products,movements,warehouseId,
    attachments,issues,counts,omitted,preRename};
}
