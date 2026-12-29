import { Plus,Search } from 'lucide-react';
import { useState } from 'react';
import { Link,useOutletContext } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { api,currentDate,dateLabel,message,moneyLabel,useResource,type User,type DocumentRow,type Page } from './api';
import { Badge,Dialog,Empty,Failure,Field,Loader,PageHeader,Table } from './ui';

type Account={id:string;code:string;name:string;type:string};
type Journal={id:string;reference:string;date:string;memo:string;status:string;source?:{id:string;number:string};lines:JournalLine[]};
type JournalLine={id:string;account:Account;debit:string;credit:string;journal?:Journal};
type Trial=Account&{debit:string;credit:string;net:string};
type Balance={id:string;number:string;company?:{name:string};date:string;dueDate?:string;total:string|null;settled:string;balance:string|null};
type FinanceMode='accounts'|'journals'|'ledger'|'trial'|'receivables'|'payables'|'statements';

function totalExact(values:string[]) {
  return values.reduce((sum,value)=>{
    const [whole,minor='']=value.replace(/^-/,'').split('.');
    const magnitude=BigInt(whole)*100n+BigInt(minor.padEnd(2,'0').slice(0,2));
    return sum+(value.startsWith('-')?-magnitude:magnitude);
  },0n);
}
function minorLabel(value:bigint) {
  const magnitude=value<0n?-value:value;
  return (value<0n?'−':'')+'RM '+new Intl.NumberFormat('en-MY').format(magnitude/100n)+'.'+String(magnitude%100n).padStart(2,'0');
}
export function Finance({mode}:{mode:FinanceMode}){
  const [modal,setModal]=useState<'account'|'journal'|Journal|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [dates,setDates]=useState({from:'',to:''});
  const dateQuery=new URLSearchParams(Object.entries(dates).filter(([,v])=>v));
  const accounts=useResource<Account[]>(mode==='accounts'||modal==='journal'?'/finance/accounts':null);
  const journals=useResource<Journal[]>(mode==='journals'?'/finance/journals':null);
  const ledger=useResource<JournalLine[]>(mode==='ledger'?'/finance/ledger?'+dateQuery:null);
  const trial=useResource<Trial[]>(mode==='trial'||mode==='statements'?'/finance/trial?'+dateQuery:null);
  const sources=useResource<Page<DocumentRow>>(modal==='journal'?'/documents?size=100':null);
  const balances=useResource<Balance[]>(mode==='receivables'||mode==='payables'?'/finance/balances?direction='+(mode==='receivables'?'OUTGOING':'INCOMING'):null);
  const titles={accounts:'Chart of accounts',journals:'Journal entries',ledger:'General ledger',trial:'Trial balance',receivables:'Accounts receivable',payables:'Accounts payable',statements:'Financial reports'};
  const result={accounts,journals,ledger,trial,statements:trial,receivables:balances,payables:balances}[mode];
  const lineCols:ColumnDef<JournalLine>[]=[
    {id:'account',header:'Account',cell:({row})=><>{row.original.account.code} · {row.original.account.name}</>},
    {id:'debit',header:'Debit',cell:({row})=>moneyLabel(row.original.debit)},
    {id:'credit',header:'Credit',cell:({row})=>moneyLabel(row.original.credit)},
  ];
  const accountCols:ColumnDef<Account>[]=[{accessorKey:'code',header:'Code'},{accessorKey:'name',header:'Account'},{accessorKey:'type',header:'Type'}];
  const journalCols:ColumnDef<Journal>[]=[
    {accessorKey:'reference',header:'Journal',cell:({row})=><button className="link-button" onClick={()=>setModal(row.original)}>{row.original.reference}</button>},
    {accessorKey:'date',header:'Date',cell:({row})=>dateLabel(row.original.date)},
    {accessorKey:'memo',header:'Memo'},
    {id:'source',header:'Source document',cell:({row})=>row.original.source?<Link className="row-link" to={'/documents/'+row.original.source.id}>{row.original.source.number}</Link>:'—'},
    {accessorKey:'status',header:'Status',cell:({row})=><Badge status={row.original.status}/>},
  ];
  const trialCols:ColumnDef<Trial>[]=[
    {accessorKey:'code',header:'Code'},{accessorKey:'name',header:'Account'},
    {accessorKey:'debit',header:'Debits',cell:({row})=>moneyLabel(row.original.debit)},
    {accessorKey:'credit',header:'Credits',cell:({row})=>moneyLabel(row.original.credit)},
    {accessorKey:'net',header:'Net · D / (C)',cell:({row})=>moneyLabel(row.original.net)},
  ];
  const balanceCols:ColumnDef<Balance>[]=[
    {accessorKey:'number',header:'Invoice',cell:({row})=><Link className="row-link" to={'/documents/'+row.original.id}>{row.original.number}</Link>},
    {id:'company',header:'Counterparty',cell:({row})=>row.original.company?.name||'Unassigned'},
    {id:'due',header:'Due date',cell:({row})=>dateLabel(row.original.dueDate)},
    {accessorKey:'total',header:'Total',cell:({row})=>moneyLabel(row.original.total)},
    {accessorKey:'settled',header:'Recorded payments',cell:({row})=>moneyLabel(row.original.settled)},
    {accessorKey:'balance',header:'Balance',cell:({row})=><strong>{moneyLabel(row.original.balance)}</strong>},
  ];
  async function save(url:string,payload:unknown){
    setBusy(true);setError('');
    try{await api.post(url,payload);setModal(null);result.reload();}
    catch(e){setError(message(e));}finally{setBusy(false);}
  }
  if(mode==='statements'){
    const balance=(type:string)=>totalExact((trial.data??[]).filter(a=>a.type===type).map(a=>a.net));
    const revenue=-balance('REVENUE'),expenses=balance('EXPENSE'),assets=balance('ASSET'),liabilities=-balance('LIABILITY'),equity=-balance('EQUITY');
    return <div className="page"><PageHeader title="Financial reports" description="Summary from posted journal entries." crumb="Financial reports" actions={<button className="button secondary" onClick={()=>window.print()}>Print / PDF</button>}/>
      {trial.loading?<Loader/>:trial.error?<Failure text={trial.error}/>:<div className="detail-grid">
        <section className="panel padded"><h2>Profit and loss</h2><div className="totals"><div><span>Revenue</span><strong>{minorLabel(revenue)}</strong></div><div><span>Expenses</span><strong>{minorLabel(expenses)}</strong></div><div className="total"><span>Net result</span><strong>{minorLabel(revenue-expenses)}</strong></div></div></section>
        <section className="panel padded"><h2>Balance sheet summary</h2><div className="totals"><div><span>Assets</span><strong>{minorLabel(assets)}</strong></div><div><span>Liabilities</span><strong>{minorLabel(liabilities)}</strong></div><div><span>Equity including current result</span><strong>{minorLabel(equity+revenue-expenses)}</strong></div></div></section>
      </div>}
    </div>;
  }
  return <div className="page"><PageHeader title={titles[mode]} description={mode==='trial'?'Debit and credit movement from posted journal entries.':'Review financial records and posting activity.'} crumb={titles[mode]} actions={
    ['accounts','journals'].includes(mode)?<button className="button primary" onClick={()=>setModal(mode==='accounts'?'account':'journal')}><Plus size={16}/>{mode==='accounts'?'Add account':'New journal'}</button>:undefined}/>
    <section className="panel"><div className="card-heading table-heading"><h2>{titles[mode]}</h2>
      {(mode==='trial'||mode==='ledger')&&<div className="actions"><Field name="From"><input type="date" value={dates.from} onChange={e=>setDates({...dates,from:e.target.value})}/></Field><Field name="To"><input type="date" value={dates.to} onChange={e=>setDates({...dates,to:e.target.value})}/></Field>
        <button className="button secondary" onClick={()=>window.print()}>Print / PDF</button></div>}</div>
      {result.loading?<Loader/>:result.error?<Failure text={result.error} retry={result.reload}/>:mode==='accounts'?<Table rows={accounts.data??[]} columns={accountCols}/>
        :mode==='journals'?<Table rows={journals.data??[]} columns={journalCols}/>
        :mode==='ledger'?<Table rows={ledger.data??[]} columns={[{id:'journal',header:'Entry',cell:({row})=><>{row.original.journal?.reference}<small>{dateLabel(row.original.journal?.date)}</small></>},...lineCols]}/>
        :mode==='trial'?<Table rows={trial.data??[]} columns={trialCols}/>:<Table rows={balances.data??[]} columns={balanceCols}/>}
    </section>
    {modal==='account'&&<Dialog title="Add account" close={()=>{setModal(null);setError('');}}>
      <form className="form-grid" onSubmit={e=>{e.preventDefault();void save('/finance/accounts',Object.fromEntries(new FormData(e.currentTarget)));}}>
        <Field name="Account code"><input name="code" required/></Field><Field name="Account name"><input name="name" required/></Field>
        <Field name="Type"><select name="type"><option>ASSET</option><option>LIABILITY</option><option>EQUITY</option><option>REVENUE</option><option>EXPENSE</option></select></Field>
        {error&&<Failure text={error}/>}<div className="wide actions form-actions"><button className="button primary" disabled={busy}>Save account</button></div>
      </form>
    </Dialog>}
    {modal==='journal'&&<Dialog title="New journal entry" close={()=>{setModal(null);setError('');}}>
      <form className="form-grid" onSubmit={e=>{
        e.preventDefault();const q=Object.fromEntries(new FormData(e.currentTarget));
        void save('/finance/journals',{reference:q.reference,date:q.date,memo:q.memo,sourceId:q.sourceId||null,lines:[{accountId:q.debit,debit:q.amount,credit:'0'},{accountId:q.credit,debit:'0',credit:q.amount}]});
      }}>
        <Field name="Reference"><input name="reference" required placeholder="JE-0104"/></Field><Field name="Date"><input name="date" required type="date" defaultValue={currentDate()}/></Field>
        <Field name="Memo" wide><input name="memo" required/></Field><Field name="Source document" wide><select name="sourceId"><option value="">Manual journal</option>{sources.data?.items.filter(x=>x.status==='APPROVED'||x.status==='RECORDED').map(x=><option key={x.id} value={x.id}>{x.number} · {x.company?.name}</option>)}</select></Field>
        {['debit','credit'].map(k=><Field key={k} name={(k==='debit'?'Debit':'Credit')+' account'}><select name={k} required><option value="">Choose account</option>{accounts.data?.map(a=><option value={a.id} key={a.id}>{a.code} · {a.name}</option>)}</select></Field>)}
        <Field name="Amount (MYR)"><input name="amount" type="number" required min=".01" step=".01"/></Field>
        {error&&<Failure text={error}/>}<div className="wide actions form-actions"><button className="button primary" disabled={busy}>Save draft</button></div>
      </form>
    </Dialog>}
    {modal&&typeof modal==='object'&&<Dialog title={modal.reference} close={()=>{setModal(null);setError('');}}>
      <p>{modal.memo} · {dateLabel(modal.date)}</p><Table rows={modal.lines} columns={lineCols}/>
      {error&&<Failure text={error}/>}
      {modal.status==='Draft'&&<div className="actions form-actions"><button className="button primary" disabled={busy} onClick={()=>void save('/finance/journals/'+modal.id+'/post',{})}>Post entry</button></div>}
    </Dialog>}
  </div>;
}

type Product={id:string;code:string;name:string;unit?:string;category?:string;description?:string};
type Warehouse={id:string;name:string};
type Movement={id:string;product:Product;warehouse:Warehouse;quantity:string;kind:string;reference?:string;date?:string;document?:{id:string;number:string}};
type Stock={product:Product;warehouse:Warehouse;quantity:string};
type InventoryMode='products'|'warehouses'|'stock'|'movements';
export function Inventory({mode}:{mode:InventoryMode}){
  const user=useOutletContext<User>();
  const write=user.role==='ADMIN'||user.role==='MANAGER';
  const [search,setSearch]=useState('');
  const [modeForm,setModeForm]=useState<'product'|'warehouse'|'movement'|null>(null);
  const [product,setProduct]=useState<Product|null>(null);
  const [movementKind,setMovementKind]=useState('Receipt');
  const transfer=movementKind==='Transfer';
  const sourceKind=movementKind==='Receipt'?'GOODS_RECEIPT':movementKind==='Issue'?'DELIVERY_ORDER':null;
  const sources=useResource<Page<DocumentRow>>(modeForm==='movement'&&sourceKind?'/documents?size=100&kind='+sourceKind:null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const products=useResource<Product[]>(mode==='products'||modeForm==='movement'?'/inventory/products?search='+encodeURIComponent(modeForm==='movement'?'':search):null);
  const warehouses=useResource<Warehouse[]>(mode==='warehouses'||modeForm==='movement'?'/inventory/warehouses':null);
  const stock=useResource<Stock[]>(mode==='stock'?'/inventory/balances':null);
  const movement=useResource<Movement[]>(mode==='movements'?'/inventory/movements':null);
  const titles={products:'Products',warehouses:'Warehouses',stock:'Stock levels',movements:'Stock movements'};
  const selected={products,warehouses,stock,movements:movement}[mode];
  const productCols:ColumnDef<Product>[]=[
    {accessorKey:'code',header:'Item code'},{accessorKey:'name',header:'Material'},{accessorKey:'unit',header:'Unit'},
    {accessorKey:'category',header:'Category'},{id:'action',header:'',cell:({row})=>write&&<button className="button secondary" onClick={()=>{setProduct(row.original);setModeForm('product');}}>Edit</button>},
  ];
  const stockCols=<T extends Stock,>():ColumnDef<T>[]=>[
    {id:'name',header:'Material',cell:({row})=><><strong>{row.original.product?.name}</strong><small>{row.original.product?.code}</small></>},
    {id:'warehouse',header:'Warehouse',cell:({row})=>row.original.warehouse?.name},
    {accessorKey:'quantity',header:'Quantity',cell:({row})=><>{row.original.quantity} {row.original.product?.unit}</>},
  ];
  const movementCols:ColumnDef<Movement>[]=[
    {accessorKey:'date',header:'Date',cell:({row})=>dateLabel(row.original.date)},...stockCols<Movement>(),
    {accessorKey:'kind',header:'Movement'},{id:'reference',header:'Reference',cell:({row})=>row.original.document?<Link className="row-link" to={'/documents/'+row.original.document.id}>{row.original.document.number}</Link>:row.original.reference||'—'},
  ];
  return <div className="page"><PageHeader title={titles[mode]} description="Electrical materials, storage locations and movement history." crumb={titles[mode]}
    actions={write&&<button className="button primary" onClick={()=>{setProduct(null);setMovementKind('Receipt');setModeForm(mode==='products'?'product':mode==='warehouses'?'warehouse':'movement');}}><Plus size={16}/>{mode==='products'?'Add product':mode==='warehouses'?'Add warehouse':'Record movement'}</button>}/>
    <section className="panel"><div className="card-heading table-heading"><h2>{titles[mode]}</h2>{mode==='products'&&<label className="search-input"><Search size={16}/><input placeholder="Search products" aria-label="Search products" value={search} onChange={e=>setSearch(e.target.value)}/></label>}</div>
    {selected.loading?<Loader/>:selected.error?<Failure text={selected.error} retry={selected.reload}/>:mode==='products'?<Table rows={products.data??[]} columns={productCols}/>:mode==='warehouses'?<Table rows={warehouses.data??[]} columns={[{accessorKey:'name',header:'Warehouse'}]}/>:mode==='stock'?<Table rows={stock.data??[]} columns={stockCols<Stock>()}/>:<Table rows={movement.data??[]} columns={movementCols}/>}</section>
    {modeForm&&<Dialog title={modeForm==='product'?(product?'Edit product':'Add product'):modeForm==='warehouse'?'Add warehouse':'Record stock movement'} close={()=>{setModeForm(null);setError('');}}>
      <form className="form-grid" onSubmit={async e=>{
        e.preventDefault();setError('');setBusy(true);
        const data=Object.fromEntries(new FormData(e.currentTarget));
        if(data.documentId==='')delete data.documentId;
        try {
          if(modeForm==='product'&&product)await api.patch('/inventory/products/'+product.id,data);
          else await api.post('/inventory/'+({product:'products',warehouse:'warehouses',movement:'movements'}[modeForm]),data);
          setModeForm(null);selected.reload();
        }catch(err){setError(message(err));}finally{setBusy(false);}
      }}>
        {modeForm==='product'&&<><Field name="Item code"><input name="code" defaultValue={product?.code} required/></Field><Field name="Material name"><input name="name" defaultValue={product?.name} required/></Field>
          <Field name="Unit"><input name="unit" defaultValue={product?.unit}/></Field><Field name="Category"><input name="category" defaultValue={product?.category}/></Field></>}
        {modeForm==='warehouse'&&<Field name="Warehouse name" wide><input name="name" required/></Field>}
        {modeForm==='movement'&&<>
          <Field name="Product" wide><select name="productId" required><option value="">Choose material</option>{products.data?.map(p=><option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></Field>
          <Field name="Warehouse"><select name="warehouseId" required><option value="">Choose warehouse</option>{warehouses.data?.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
          <Field name="Movement"><select name="kind" onChange={e=>setMovementKind(e.target.value)}><option>Receipt</option><option>Issue</option><option>Add adjustment</option><option>Subtract adjustment</option><option>Transfer</option></select></Field>
          {transfer&&<Field name="Destination"><select name="toWarehouseId" required><option value="">Choose warehouse</option>{warehouses.data?.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>}
          <Field name="Quantity"><input name="quantity" type="number" min=".000001" step=".000001" required/></Field>
          <Field name="Date"><input name="date" type="date" defaultValue={currentDate()} required/></Field>
          {sourceKind&&<Field name="Linked document" wide><select name="documentId" key={sourceKind}><option value="">No linked document</option>{sources.data?.items.filter(x=>x.status==='APPROVED'||x.status==='RECORDED').map(x=><option key={x.id} value={x.id}>{x.number} · {x.company?.name}</option>)}</select></Field>}
          <Field name="Document reference" wide><input name="reference" placeholder="GRN or project reference"/></Field>
        </>}
        {error&&<Failure text={error}/>}<div className="actions form-actions wide"><button className="button primary" disabled={busy}>Save</button></div>
      </form>
    </Dialog>}
  </div>;
}

export function Admin({mode}:{mode:'staff'|'audit'|'imports'}){
  type Event={id:string;label:string;actor?:string;action:string;occurredAt:string};
  type Run={id:string;source:string;createdAt:string;sha256:string;counts:{counts:Record<string,number>;issues:Record<string,number>;attachmentMetadataOnly:number}};
  const staff=useResource<User[]>(mode==='staff'?'/users':null);
  const trail=useResource<Event[]>(mode==='audit'?'/audit':null);
  const imports=useResource<Run[]>(mode==='imports'?'/imports':null);
  const [open,setOpen]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const user=useOutletContext<User>();
  const title={staff:'Staff access',audit:'Audit activity',imports:'Legacy imports'}[mode];
  const result={staff,trail,imports}[mode==='audit'?'trail':mode];
  const sc:ColumnDef<User>[]=[{accessorKey:'name',header:'Name'},{accessorKey:'email',header:'Email'},{accessorKey:'role',header:'Role',cell:({row})=><Badge status={row.original.role}/>},
    {id:'status',header:'Status',cell:({row})=><Badge status={row.original.active?'Active':'Disabled'}/>}];
  const ec:ColumnDef<Event>[]=[{accessorKey:'label',header:'Record'},{accessorKey:'action',header:'Action'},{accessorKey:'actor',header:'Actor'},{accessorKey:'occurredAt',header:'Date',cell:({row})=>dateLabel(row.original.occurredAt)}];
  return <div className="page"><PageHeader title={title} crumb={title} description={mode==='imports'?'Reconciliation reports for records transferred to PostgreSQL.':undefined}
    actions={mode==='staff'&&user.role==='ADMIN'&&<button className="button primary" onClick={()=>setOpen(true)}><Plus size={16}/> Add staff account</button>}/>
    {result.loading?<Loader/>:result.error?<Failure text={result.error} retry={result.reload}/>:mode==='staff'?<section className="panel"><Table rows={staff.data??[]} columns={sc}/></section>:mode==='audit'?<section className="panel"><Table rows={trail.data??[]} columns={ec}/></section>:
      (imports.data??[]).length?<div className="stack">{imports.data?.map(run=><section className="panel padded" key={run.id}>
        <div className="card-heading"><div><h2>{run.source}</h2><p>Imported {dateLabel(run.createdAt)}</p></div><Badge status="Completed"/></div>
        <div className="facts">{Object.entries(run.counts.counts).map(([name,count])=><div key={name}><dt>{name.replace(/([A-Z])/g,' $1').toLowerCase()}</dt><dd>{count}</dd></div>)}</div>
        {!!run.counts.attachmentMetadataOnly&&<p className="record-note">{run.counts.attachmentMetadataOnly} attachments have metadata only.</p>}
        {Object.entries(run.counts.issues).map(([label,count])=><div className="activity-row" key={label}><span>{label}</span><strong>{count}</strong></div>)}
      </section>)}</div>:<section className="panel"><Empty title="No legacy imports yet" detail="After an administrator imports a phpMyAdmin export, its reconciliation will appear here."/></section>}
    {open&&<Dialog title="Add staff account" close={()=>{setOpen(false);setError('');}}><form className="form-grid" onSubmit={async e=>{
      e.preventDefault();setError('');setBusy(true);
      try{await api.post('/users',Object.fromEntries(new FormData(e.currentTarget)));setOpen(false);staff.reload();}
      catch(err){setError(message(err));}finally{setBusy(false);}
    }}><Field name="Name"><input name="name" required/></Field><Field name="Email"><input name="email" type="email" required/></Field>
      <Field name="Role"><select name="role"><option>VIEWER</option><option>CLERK</option><option>MANAGER</option><option>ADMIN</option></select></Field>
      <Field name="Initial password"><input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={72}/></Field>
      {error&&<Failure text={error}/>}<div className="actions wide form-actions"><button className="button primary" disabled={busy}>Create account</button></div></form></Dialog>}
  </div>;
}
