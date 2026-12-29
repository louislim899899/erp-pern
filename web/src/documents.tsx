import { ArrowDownUp, ArrowLeft, ArrowRight, Check, Download, FileText, Filter, Paperclip, Plus, Search, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm, type FieldPath } from 'react-hook-form';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import {
  api,dateField,dateLabel,download,kinds,message,moneyLabel,useResource,useDuplicateCheck,currentDate,
  type Direction,type DocumentRow,type Kind,type Page,type Status,type User,type Company,type Project,
} from './api';
import { scanTypes, scanUrl } from './scan-types';
import { manualDocumentTypes, manualDocumentUrl, selectedDirection } from './manual-document-types';
import { Badge,Dialog,Empty,Failure,Field,Loader,PageHeader,Pager,Table } from './ui';

export const catalogs = {
  quotations:{title:'Quotations',kind:'QUOTATION'},
  'sales-orders':{title:'Sales orders',kind:'SALES_ORDER',direction:'OUTGOING'},
  'delivery-orders':{title:'Delivery orders',kind:'DELIVERY_ORDER',direction:'OUTGOING'},
  'sales-invoices':{title:'Sales invoices',kind:'INVOICE',direction:'OUTGOING'},
  'customer-payments':{title:'Customer payments',kind:'PAYMENT',direction:'INCOMING'},
  requisitions:{title:'Purchase requisitions',kind:'REQUISITION',direction:'OUTGOING'},
  'purchase-orders':{title:'Purchase orders',kind:'PURCHASE_ORDER'},
  'goods-received':{title:'Goods received notes',kind:'GOODS_RECEIPT',direction:'INCOMING'},
  'supplier-invoices':{title:'Supplier invoices',kind:'INVOICE',direction:'INCOMING'},
  'supplier-payments':{title:'Supplier payments',kind:'PAYMENT',direction:'OUTGOING'},
  expenses:{title:'Expenses',kind:'EXPENSE',direction:'OUTGOING'},
} satisfies Record<string,{title:string;kind:Kind;direction?:Direction}>;
const definitions:Record<string,{title:string;kind?:Kind;direction?:Direction;status?:Status}>={
  ...catalogs,register:{title:'Document register'},approvals:{title:'Approval queue',status:'PENDING_APPROVAL'},
};
const flowByType:Record<string,string>={
  QUOTATION:'sales-orders',SALES_ORDER:'delivery-orders',DELIVERY_ORDER:'sales-invoices',
  REQUISITION:'purchase-orders',PURCHASE_ORDER:'goods-received',GOODS_RECEIPT:'supplier-invoices',
};
const transitions:Record<string,{title:string;verb:string;reason?:boolean}> = {
  submit:{title:'Submit for approval',verb:'Submit'},approve:{title:'Approve document',verb:'Approve'},
  revoke:{title:'Revoke approval',verb:'Revoke'},void:{title:'Void document',verb:'Void',reason:true},
  delete:{title:'Archive draft',verb:'Archive'},
};
const knownStates=['DRAFT','PENDING_APPROVAL','RECORDED','APPROVED','VOID'];

export function DocumentRegister({catalog='register'}:{catalog?:string}){
  const config=definitions[catalog]??definitions.register;
  const user=useOutletContext<User>();
  const [params,setParams]=useSearchParams();
  const [filter,setFilter]=useState(false);
  const [scanDialog,setScanDialog]=useState(false);
  const [newDocumentDialog,setNewDocumentDialog]=useState(false);
  const [error,setError]=useState('');
  const search=params.get('search')??'',page=Number(params.get('page')||1),projectId=params.get('projectId')??'';
  const status=config.status??params.get('status')??'',archived=params.get('archived')??'false';
  const query=new URLSearchParams({page:String(page),size:'12',search,sort:params.get('sort')??'date',order:params.get('order')??'desc',archived});
  if(config.kind)query.set('kind',config.kind);
  if(config.direction)query.set('direction',config.direction);
  if(status)query.set('status',status);
  for(const k of ['projectId','companyId','from','to'])if(params.get(k))query.set(k,params.get(k)!);
  const response=useResource<Page<DocumentRow>>('/documents?'+query);
  const projects=useResource<Page<Project>>(filter?'/projects?size=100':null);
  function update(values:Record<string,string|undefined>){
    setParams(prev=>{
      const next=new URLSearchParams(prev);
      if(!('page'in values))next.delete('page');
      Object.entries(values).forEach(([k,v])=>v?next.set(k,v):next.delete(k));
      return next;
    },{replace:true});
  }
  function sort(key:string){update({sort:key,order:params.get('sort')===key&&params.get('order')==='asc'?'desc':'asc'});}
  const columns:ColumnDef<DocumentRow>[]=[
    {id:'number',header:()=> <button className="sort" onClick={()=>sort('number')}>Document <ArrowDownUp size={12}/></button>,cell:({row})=><><Link className="row-link" to={'/documents/'+row.original.id}>{row.original.number}</Link><small>{kinds[row.original.kind]} · {row.original.direction.toLowerCase()}</small></>},
    {id:'party',header:'Counterparty / project',cell:({row})=><>{row.original.company?.name??'Unassigned'}<small>{row.original.project?.name??'No project'}</small></>},
    {id:'date',header:()=> <button className="sort" onClick={()=>sort('date')}>Date <ArrowDownUp size={12}/></button>,cell:({row})=>dateLabel(row.original.date)},
    {id:'total',header:()=> <button className="sort" onClick={()=>sort('amount')}>Amount <ArrowDownUp size={12}/></button>,cell:({row})=><span className="amount">{moneyLabel(row.original.total)}</span>},
    {id:'status',header:'Status',cell:({row})=><div className="actions"><Badge status={row.original.archived?'Archived':row.original.status}/>{row.original.legacyStatus?.trim().toLowerCase()==='paid'&&<span className="tag">Legacy paid</span>}</div>},
    {id:'action',header:'',cell:({row})=><Link className="icon-button" aria-label={'Open '+row.original.number} to={'/documents/'+row.original.id}><ArrowRight size={15}/></Link>},
  ];
  return <div className="page">
    <PageHeader title={config.title} description={catalog==='approvals'?'Review and release project documents.':'Track project documents, counterparties and accounting evidence.'}
      crumb={config.title}
      actions={<>{user.role!=='VIEWER'&&catalog==='register'&&<button className="button secondary" onClick={()=>setScanDialog(true)}>Scan document</button>}{user.role!=='VIEWER'&&catalog==='supplier-invoices'&&<Link className="button secondary" to="/invoice-intake">Scan invoices</Link>}<button className="button secondary" onClick={()=>download('/documents/export?'+query,'powerlight-documents.csv').catch(e=>setError(message(e)))}><Download size={15}/> Export CSV</button>
        {user.role!=='VIEWER'&&catalog!=='approvals'&&(catalog==='register'?<button className="button primary" onClick={()=>setNewDocumentDialog(true)}><Plus size={16}/> New document</button>:<Link className="button primary" to={manualDocumentUrl({label:config.title,catalog},projectId)}><Plus size={16}/> New document</Link>)}</>}/>
    {error&&<Failure text={error}/>}
    <section className="panel">
      <div className="card-heading table-heading"><div><h2>{catalog==='approvals'?'Pending approval':'Accounting documents'}</h2><p>{response.data?.total??0} records</p></div><div className="actions">
        <label className="search-input"><Search size={16}/><input aria-label="Search records" placeholder="Search documents" value={search} onChange={e=>update({search:e.target.value})}/></label>
        <button className="button secondary" onClick={()=>setFilter(true)}><Filter size={15}/> Filters</button></div></div>
      {response.loading?<Loader/>:response.error?<Failure text={response.error} retry={response.reload}/>:<><Table rows={response.data?.items??[]} columns={columns}/>
        <Pager total={response.data?.total??0} page={page} size={12} onPage={value=>update({page:String(value)})}/></>}
    </section>
    {newDocumentDialog&&<Dialog title="Choose a document to create" close={()=>setNewDocumentDialog(false)}><div className="scan-type-list">{manualDocumentTypes.map(type=><Link key={type.label} className="button secondary" to={manualDocumentUrl(type,projectId)}>{type.label}</Link>)}</div></Dialog>}
    {scanDialog&&<Dialog title="Choose a document to scan" close={()=>setScanDialog(false)}><div className="scan-type-list">{scanTypes.map(type=><Link key={type.kind+type.direction} className="button secondary" to={scanUrl(type.kind,type.direction)}>{type.label}</Link>)}</div></Dialog>}
    {filter&&<Dialog title="Filter documents" close={()=>setFilter(false)}>
      <form onSubmit={e=>{
        e.preventDefault();const form=new FormData(e.currentTarget);
        update(Object.fromEntries(['status','projectId','from','to','archived'].map(k=>[k,String(form.get(k)||'')])));
        setFilter(false);
      }} className="form-grid">
        {!config.status&&<Field name="Status"><select name="status" defaultValue={status}><option value="">All statuses</option>{knownStates.map(s=><option key={s} value={s}>{s.replaceAll('_',' ').toLowerCase()}</option>)}</select></Field>}
        <Field name="Project"><select name="projectId" defaultValue={projectId}><option value="">All projects</option>{projects.data?.items.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field name="From"><input type="date" name="from" defaultValue={params.get('from')??''}/></Field>
        <Field name="To"><input type="date" name="to" defaultValue={params.get('to')??''}/></Field>
        <Field name="Record visibility"><select name="archived" defaultValue={archived}><option value="false">Active records</option><option value="true">Archived records</option></select></Field>
        <div className="actions wide form-actions"><button type="button" className="button secondary" onClick={()=>{update({status:'',projectId:'',from:'',to:'',archived:''});setFilter(false);}}>Clear</button><button className="button primary">Apply filters</button></div>
      </form>
    </Dialog>}
  </div>;
}

export function DocumentDetail(){
  const {id}=useParams();
  const actor=useOutletContext<User>();
  const nav=useNavigate();
  const result=useResource<DocumentRow>('/documents/'+id);
  const [tab,setTab]=useState('Overview');
  const [action,setAction]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  if(result.loading)return <Loader/>;
  if(!result.data)return <Failure text={result.error??'Document unavailable.'} retry={result.reload}/>;
  const r=result.data;
  const manage=actor.role==='ADMIN'||actor.role==='MANAGER';
  const write=actor.role!=='VIEWER'&&!r.archived;
  const next=r.kind==='INVOICE'?(r.direction==='OUTGOING'?'customer-payments':'supplier-payments'):
    r.kind==='QUOTATION'&&r.direction==='INCOMING'?'purchase-orders':
    r.kind==='PURCHASE_ORDER'&&r.direction==='INCOMING'?'delivery-orders':flowByType[r.kind];
  const canContinue=write&&next&&['APPROVED','RECORDED'].includes(r.status)&&(r.kind!=='INVOICE'||Number(r.paid??0)<Number(r.total??0));
  const change=async (note:string)=>{
    setBusy(true);setError('');
    try {
      if(action==='delete'){await api.delete('/documents/'+id);nav('/register');return;}
      await api.post('/documents/'+id+'/'+action,{version:r.version,note:note||null});
      setAction('');result.reload();
    } catch(e){setError(message(e));}
    finally{setBusy(false);}
  };
  const lineColumns:ColumnDef<NonNullable<DocumentRow['lines']>[number]>[]=[
    {accessorKey:'description',header:'Description',cell:({row})=><>{row.original.description}<small>{[row.original.boq,row.original.unit].filter(Boolean).join(' · ')}</small></>},
    {accessorKey:'quantity',header:'Quantity',cell:({row})=>row.original.quantity??'—'},
    {accessorKey:'unitPrice',header:'Unit price',cell:({row})=>moneyLabel(row.original.unitPrice)},
    {accessorKey:'amount',header:'Amount',cell:({row})=><strong className="amount">{moneyLabel(row.original.amount)}</strong>},
  ];
  return <div className="page">
    <div className="print-brand">Powerlight Electrical Contracting</div>
    <PageHeader title={r.number} description={kinds[r.kind]+' · '+(r.company?.name??'Unassigned counterparty')} crumb={<><Link to="/register">Documents</Link> <span> / {r.number}</span></>}
      actions={<>
        <button className="button secondary" onClick={()=>window.print()}><Download size={15}/> Print / PDF</button>
        {write&&r.status==='DRAFT'&&<><Link className="button secondary" to={'/documents/'+r.id+'/edit'}>Edit draft</Link><button className="button primary" onClick={()=>setAction('submit')}><Send size={15}/> Submit for approval</button></>}
        {write&&manage&&(r.status==='PENDING_APPROVAL'||r.status==='RECORDED')&&<button className="button primary" onClick={()=>setAction('approve')}><Check size={15}/> Approve</button>}
        {canContinue&&<Link className="button secondary" to={'/documents/new?catalog='+next+'&sourceId='+r.id}><ArrowRight size={15}/> Create {catalogs[next as keyof typeof catalogs].title.toLowerCase().replace(/s$/,'')}</Link>}
      </>}/>
    <div className="tabs" aria-label="Document sections">
      {['Overview','Attachments','Activity'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}
    </div>
    {error&&!action&&<Failure text={error}/>}
    {tab==='Overview'&&<div className="detail-grid">
      <div className="stack">
        <section className="panel padded">
          <div className="card-heading"><h2>Document details</h2><div className="actions"><Badge status={r.archived?'Archived':r.status}/>{r.legacyKey&&<span className="tag">Imported</span>}</div></div>
          <dl className="facts"><div><dt>Counterparty</dt><dd>{r.company?.name||'Unassigned'}</dd></div>
            <div><dt>Project</dt><dd>{r.project?<Link to={'/projects/'+r.project.id}>{r.project.name}</Link>:'Unassigned'}</dd></div>
            <div><dt>Document date</dt><dd>{dateLabel(r.date)}</dd></div><div><dt>Due date</dt><dd>{dateLabel(r.dueDate)}</dd></div>
            <div><dt>Source document</dt><dd>{r.source?<Link to={'/documents/'+r.source.id}>{r.source.number}</Link>:r.sourceReference||'—'}</dd></div>
            <div><dt>Delivery order</dt><dd>{r.deliveryNumber||'—'}{r.deliveryDate?' · '+dateLabel(r.deliveryDate):''}</dd></div>
            {r.terms&&<div><dt>Payment terms</dt><dd>{r.terms}</dd></div>}
            {r.legacyStatus&&<div><dt>Original status</dt><dd>{r.legacyStatus}</dd></div>}
          </dl>{r.notes&&<p className="record-note">{r.notes}</p>}
        </section>
        <section className="panel"><div className="card-heading table-heading"><h2>Line items</h2></div>{r.lines?.length?<Table rows={r.lines} columns={lineColumns}/>:<Empty title="No line items recorded"/>}</section>
        {Boolean(r.jobs?.length)&&<section className="panel padded"><h2>BOQ jobs</h2>{r.jobs?.map(l=><div className="activity-row" key={l.jobId+'-'+l.groupNo}><FileText size={17}/><span>{l.job.boq} {l.job.name}</span><small>{l.groupNo?'Group '+l.groupNo:'Direct link'}</small></div>)}</section>}
      </div>
      <div className="stack">
        <section className="panel padded"><h2>Document summary</h2><div className="totals">
          {(['subtotal','shipping','tax','discount','deposit'] as const).filter(k=>k==='subtotal'||Number(r[k])!==0&&r[k]!=null).map(k=><div key={k}><span>{k[0].toUpperCase()+k.slice(1)}</span><strong>{moneyLabel(r[k])}</strong></div>)}
          <div className="total"><span>Recorded total</span><strong>{moneyLabel(r.total)}</strong></div>
          {r.paid!=null&&<div><span>Settled amount</span><strong>{moneyLabel(r.paid)}</strong></div>}
          {Number(r.legacyPaid??0)>0&&<div><span>Marked paid in Yii2</span><strong>{moneyLabel(r.legacyPaid)}</strong></div>}
        </div></section>
        {Boolean(r.successors?.length)&&<section className="panel padded"><h2>Related documents</h2>{r.successors?.map(x=><Link className="activity-row row-link" key={x.id} to={'/documents/'+x.id}>{x.number} <ArrowRight size={13}/></Link>)}</section>}
        {write&&(r.status==='DRAFT'||manage&&['APPROVED','PENDING_APPROVAL','RECORDED'].includes(r.status))&&<section className="panel padded">
          <h2>Record actions</h2><div className="actions panel-actions">
          {r.status==='DRAFT'&&<button className="button secondary danger" onClick={()=>setAction('delete')}>Archive draft</button>}
          {manage&&r.status==='APPROVED'&&<button className="button secondary" onClick={()=>setAction('revoke')}>Revoke approval</button>}
          {manage&&['APPROVED','PENDING_APPROVAL','RECORDED'].includes(r.status)&&<button className="button secondary danger" onClick={()=>setAction('void')}>Void document</button>}</div>
        </section>}
      </div>
    </div>}
    {tab==='Attachments'&&<section className="panel padded">
      <div className="card-heading"><h2>Supporting documents</h2>{write&&r.status!=='VOID'&&<label className="button secondary upload"><Paperclip size={15}/> Add attachment
        <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy} onChange={async e=>{
          const file=e.target.files?.[0];if(!file)return;
          const data=new FormData();data.append('file',file);
          setBusy(true);setError('');
          try{await api.post('/documents/'+r.id+'/attachments',data);result.reload();}
          catch(err){setError(message(err));}finally{setBusy(false);}
        }}/></label>}</div>
      {!r.attachments?.length?<Empty title="No supporting files"/>:r.attachments.map(f=><div className="activity-row" key={f.id}><FileText size={17}/><span>{f.name}<small>{f.category||'Supporting document'}</small></span>
        {f.available?<button className="button secondary" onClick={()=>download('/attachments/'+f.id+'/download',f.name).catch(e=>setError(message(e)))}>Download</button>:<span className="tag">Metadata only</span>}</div>)}
    </section>}
    {tab==='Activity'&&<section className="panel padded"><h2>Approval history</h2>{!r.approvals?.length?<Empty title="No recorded approval decisions"/>:
      r.approvals.map(a=><div className="activity-row" key={a.id}><Check size={16}/><span><strong>{a.decision}</strong><small>{a.actor||'Legacy record'}{a.note?' · '+a.note:''}</small></span><small>{dateLabel(a.occurredAt)}</small></div>)}</section>}
    {action&&<Dialog title={transitions[action].title} close={()=>{setAction('');setError('');}}>
      <form className="stack" onSubmit={e=>{e.preventDefault();void change(String(new FormData(e.currentTarget).get('note')||''));}}>
        <p>{r.number} · {moneyLabel(r.total)}</p>
        {action!=='delete'&&<Field name={transitions[action].reason?'Reason':'Note (optional)'}><textarea name="note" required={transitions[action].reason} maxLength={1000}/></Field>}
        {error&&<Failure text={error}/>}
        <div className="actions form-actions"><button type="button" className="button secondary" onClick={()=>setAction('')}>Cancel</button><button className="button primary" disabled={busy}>{transitions[action].verb}</button></div>
      </form>
    </Dialog>}
  </div>;
}

type EditForm = {
  kind:Kind;direction:Direction;number:string;date:string;dueDate:string;projectId:string;companyId:string;sourceId:string;
  sourceReference:string;deliveryNumber:string;deliveryDate:string;notes:string;terms:string;
  tax:string;discount:string;deposit:string;shipping:string;
  lines:{description:string;quantity:string;unitPrice:string;unit:string;boq:string}[];
  jobLinks:{jobId:string;groupNo:number}[];
};
const blankLine=()=>({description:'',quantity:'1',unitPrice:'0',unit:'',boq:''});
const scaled=(value:string,scale=6)=>{
  const [whole='',fraction='']=String(value??'').split('.');
  if(!/^\d*$/.test(whole)||!/^\d*$/.test(fraction))return 0n;
  return BigInt((whole||'0')+fraction.slice(0,scale).padEnd(scale,'0'));
};
const cents=(l:EditForm['lines'][number])=>(scaled(l.quantity)*scaled(l.unitPrice)+5000000000n)/10000000000n;
const formatCents=(value:bigint)=>moneyLabel(Number(value)/100);

export function DocumentForm({edit=false}:{edit?:boolean}){
  const {id}=useParams();
  const [params]=useSearchParams();
  const sourceId=params.get('sourceId');
  const record=useResource<DocumentRow>(edit?'/documents/'+id:sourceId?'/documents/'+sourceId:null);
  if(record.loading)return <Loader/>;
  if(record.error)return <Failure text={record.error}/>;
  const conf=definitions[params.get('catalog')??'register']??definitions.register;
  return <DocumentEditor key={(edit?id:sourceId)??params.toString()} existing={edit?record.data:undefined} source={edit?undefined:record.data}
    kind={conf.kind} direction={conf.direction??selectedDirection(params.get('direction'))} projectId={params.get('projectId')||undefined}/>;
}

function DocumentEditor({existing,source,kind,direction,projectId}:{existing?:DocumentRow;source?:DocumentRow;kind?:Kind;direction?:Direction;projectId?:string}){
  const inherited=existing??source;
  const initial:EditForm={
    kind:existing?.kind??kind??'INVOICE', direction:existing?.direction??direction??(kind==='PURCHASE_ORDER'?'OUTGOING':'INCOMING'),
    number:existing?.number??'',date:dateField(existing?.date)||currentDate(),dueDate:dateField(existing?.dueDate),
    projectId:inherited?.projectId||projectId||'',companyId:inherited?.companyId||'',sourceId:existing?.sourceId||source?.id||'',
    sourceReference:existing?.sourceReference||'',deliveryNumber:existing?.deliveryNumber||'',deliveryDate:dateField(existing?.deliveryDate),
    notes:existing?.notes||'',terms:existing?.terms||'',tax:existing?.tax||'0',discount:existing?.discount||'0',deposit:existing?.deposit||'0',shipping:existing?.shipping||'0',
    lines:kind==='PAYMENT'&&source?[{...blankLine(),description:'Payment against '+source.number,unitPrice:String(Math.max(0,Number(source.total??0)-Number(source.paid??0)))}]:
      inherited?.lines?.length? inherited.lines.map(l=>({description:l.description,quantity:l.quantity||'1',unitPrice:l.unitPrice||'0',unit:l.unit||'',boq:l.boq||''})):[source?{...blankLine(),description:source.number,unitPrice:source.total||'0'}:blankLine()],
    jobLinks:existing?.jobs?.map(j=>({jobId:j.jobId,groupNo:j.groupNo}))??[],
  };
  return <EditorBody existing={existing} initial={initial} />;
}

function EditorBody({existing,initial}:{existing?:DocumentRow;initial:EditForm}){
  const navigate=useNavigate();
  const {register,control,watch,handleSubmit,formState:{isSubmitting},setValue}=useForm<EditForm>({defaultValues:initial});
  const lines=useFieldArray({control,name:'lines'});
  const jobLinks=useFieldArray({control,name:'jobLinks'});
  const form=watch();
  const companies=useResource<Page<Company>>('/companies?size=100');
  const projects=useResource<Page<Project>>('/projects?size=100');
  const selected=useResource<Project>(form.projectId?'/projects/'+form.projectId:null);
  const sources=useResource<Page<DocumentRow>>(form.projectId?'/documents?projectId='+form.projectId+'&size=100':null);
  const [error,setError]=useState('');
  const number=form.number?.trim()??'';
  const numberCheck=useDuplicateCheck(number&&number.length<=200&&form.companyId?'/documents/check-number?'+new URLSearchParams({number,companyId:form.companyId,kind:form.kind,direction:form.direction,...(existing?{excludeId:existing.id}:{})}):null);
  const subtotal=(form.lines??[]).reduce((sum,l)=>sum+cents(l),0n);
  const total=subtotal+scaled(form.tax,2)+scaled(form.shipping,2)-scaled(form.deposit,2)-scaled(form.discount,2);
  const title=(existing?'Edit ':'New ')+kinds[form.kind].toLowerCase();
  const save=handleSubmit(async value=>{
    if(numberCheck.exists||numberCheck.checking)return;
    setError('');
    try {
      const payload={...value,kind:existing?.kind??value.kind,direction:existing?.direction??value.direction,date:value.date,dueDate:value.dueDate||null,projectId:value.projectId||null,sourceId:value.sourceId||null,
        deliveryDate:value.deliveryDate||null,jobLinks:value.jobLinks.filter(x=>x.jobId),
        tax:value.tax||'0',discount:value.discount||'0',deposit:value.deposit||'0',shipping:value.shipping||'0'};
      const result=existing?await api.patch<DocumentRow>('/documents/'+existing.id,{...payload,version:existing.version}):await api.post<DocumentRow>('/documents',payload);
      navigate('/documents/'+result.data.id);
    }catch(e){setError(message(e));}
  });
  return <div className="page">
    <PageHeader title={title} description="Record the commercial document and its project references." crumb={<Link to="/register">Documents</Link>}
      actions={<><Link className="button secondary" to={existing?'/documents/'+existing.id:'/register'}><ArrowLeft size={15}/> Cancel</Link><button className="button primary" type="submit" form="document-form" disabled={isSubmitting||numberCheck.exists||numberCheck.checking}>{existing?'Save changes':'Save draft'}</button></>}/>
    {error&&<Failure text={error}/>}
    <form id="document-form" className="detail-grid" onSubmit={save}>
      <div className="stack">
        <section className="panel padded"><div className="card-heading"><h2>Document details</h2><Badge status="DRAFT"/></div>
          <div className="form-grid">
            <Field name="Direction"><select {...register('direction')} disabled={!!existing}><option value="INCOMING">Incoming</option><option value="OUTGOING">Outgoing</option></select></Field>
            <Field name="Document number"><input {...register('number',{required:true})} maxLength={200} required placeholder="INV-2408" aria-invalid={numberCheck.exists} aria-describedby={numberCheck.exists?'document-number-error':undefined}/>{numberCheck.exists&&<span id="document-number-error" className="field-error" role="alert">This document number already exists for this counterparty.</span>}{numberCheck.error&&<span className="field-error">Unable to check the number. It will be checked when you save.</span>}</Field>
            <Field name="Date"><input {...register('date',{required:true})} type="date" required/></Field>
            <Field name="Project"><select {...register('projectId',{onChange:()=>{setValue('sourceId','');setValue('jobLinks',[]);}})} required={form.kind!=='QUOTATION'}><option value="">Choose project</option>{projects.data?.items.map(p=><option key={p.id} value={p.id}>{p.reference} · {p.name}</option>)}</select></Field>
            <Field name="Counterparty"><select {...register('companyId',{required:true})} required><option value="">Choose company</option>{companies.data?.items.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field name="Linked document"><select {...register('sourceId')} required={form.kind==='PAYMENT'}><option value="">No linked document</option>{sources.data?.items.filter(r=>r.id!==existing?.id&&(form.kind!=='PAYMENT'||r.kind==='INVOICE')&&(!form.companyId||r.companyId===form.companyId)).map(r=><option key={r.id} value={r.id}>{r.number} · {kinds[r.kind]}</option>)}</select></Field>
            <Field name="Due date"><input {...register('dueDate')} type="date"/></Field>
            <Field name="Delivery order reference"><input {...register('deliveryNumber')} maxLength={200}/></Field>
            <Field name="Delivery order date"><input {...register('deliveryDate')} type="date"/></Field>
            <Field name="External reference"><input {...register('sourceReference')} maxLength={200}/></Field>
            <Field name="Payment terms"><input {...register('terms')} maxLength={250} placeholder="30 days"/></Field>
          </div>
        </section>
        <section className="panel padded"><div className="card-heading"><h2>Line items</h2><button type="button" className="button secondary" onClick={()=>lines.append(blankLine())}><Plus size={15}/> Add line</button></div>
          <div className="line-heading line-inputs" aria-hidden="true"><span>Description</span><span>Qty</span><span>Unit price</span><span>Amount</span><span/></div>
          {lines.fields.map((l,i)=><div className="line-inputs" key={l.id}>
            <input aria-label={'Description for line '+(i+1)} {...register(('lines.'+i+'.description') as FieldPath<EditForm>,{required:true})} required placeholder="Materials or work description" maxLength={200}/>
            <input aria-label={'Quantity for line '+(i+1)} {...register(('lines.'+i+'.quantity') as FieldPath<EditForm>)} type="number" step="0.000001" min="0.000001" required/>
            <input aria-label={'Unit price for line '+(i+1)} {...register(('lines.'+i+'.unitPrice') as FieldPath<EditForm>)} type="number" step="0.000001" min="0" required/>
            <strong className="amount">{formatCents(cents(form.lines[i]??blankLine()))}</strong>
            <button type="button" className="icon-button danger" aria-label={'Remove line '+(i+1)} disabled={lines.fields.length===1} onClick={()=>lines.remove(i)}><Trash2 size={15}/></button>
          </div>)}
        </section>
        <section className="panel padded">
          <div className="card-heading"><h2>BOQ job links</h2><button type="button" className="button secondary" disabled={!selected.data?.jobs?.length} onClick={()=>jobLinks.append({jobId:'',groupNo:0})}><Plus size={15}/> Link job</button></div>
          {jobLinks.fields.map((link,i)=><div className="job-link" key={link.id}><select aria-label={'Job '+(i+1)} {...register(('jobLinks.'+i+'.jobId') as FieldPath<EditForm>)} required><option value="">Choose job</option>{selected.data?.jobs?.map(j=><option key={j.id} value={j.id}>{j.boq} {j.name}</option>)}</select>
            <input aria-label={'Group number '+(i+1)} {...register(('jobLinks.'+i+'.groupNo') as FieldPath<EditForm>,{valueAsNumber:true})} type="number" min="0" max="100000" required/>
            <button type="button" className="icon-button danger" aria-label="Remove job link" onClick={()=>jobLinks.remove(i)}><Trash2 size={15}/></button></div>)}
        </section>
        <section className="panel padded"><h2>Notes</h2><textarea {...register('notes')} aria-label="Notes" maxLength={10000} placeholder="Project claim or supporting details"/></section>
      </div>
      <aside className="stack"><section className="panel padded"><div className="card-heading"><h2>Document summary</h2><span className="tag">MYR</span></div>
        <div className="form-grid adjustments">{(['tax','shipping','discount','deposit'] as const).map(k=><Field key={k} name={k[0].toUpperCase()+k.slice(1)}><input {...register(k)} type="number" step=".01" min="0"/></Field>)}</div>
        <div className="totals"><div><span>Subtotal</span><strong>{formatCents(subtotal)}</strong></div><div className="total"><span>Total</span><strong>{formatCents(total)}</strong></div></div>
      </section><section className="panel padded"><h2>Approval and evidence</h2><p className="muted">Save the draft before attaching the original document and submitting it for review.</p></section></aside>
    </form>
  </div>;
}
