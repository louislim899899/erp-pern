import type { ColumnDef } from '@tanstack/react-table';
import { Printer } from 'lucide-react';
import { Link,useParams,useSearchParams } from 'react-router-dom';
import { dateLabel,moneyLabel,useResource,type ProjectRef } from './api';
import { Empty,Failure,Field,Loader,PageHeader,Table } from './ui';

type Payment = {id:string;number:string;date:string|null;total:string|null};
type StatementRow = Payment & {
  dueDate:string|null;project:ProjectRef|null;settled:string;balance:string|null;
  legacySettlement:string;payments:Payment[];
};
type Statement = {
  customer:{id:string;name:string;address:string|null};through:string|null;rows:StatementRow[];
  summary:{invoiced:string;settled:string;balance:string;unknownTotals:number};
};

const columns:ColumnDef<StatementRow>[] = [
  {header:'Invoice',cell:({row:{original:invoice}})=><>
    <Link className="row-link" to={'/documents/'+invoice.id}>{invoice.number}</Link>
    {invoice.project&&<small><Link to={'/projects/'+invoice.project.id}>{invoice.project.reference}</Link></small>}
  </>},
  {header:'Invoice date',cell:({row})=>dateLabel(row.original.date)},
  {header:'Due date',cell:({row})=>dateLabel(row.original.dueDate)},
  {header:'Invoiced',cell:({row})=>row.original.total===null?'Unrecorded':moneyLabel(row.original.total)},
  {header:'Settled',cell:({row:{original:invoice}})=><>
    {moneyLabel(invoice.settled)}
    {invoice.payments.map(payment=><small key={payment.id}><Link className="row-link" to={'/documents/'+payment.id}>{payment.number}</Link> · {moneyLabel(payment.total)} · {dateLabel(payment.date)}</small>)}
    {invoice.legacySettlement!=='0'&&<small>Marked paid in legacy ERP · {moneyLabel(invoice.legacySettlement)}</small>}
  </>},
  {header:'Balance',cell:({row})=><strong>{moneyLabel(row.original.balance)}</strong>},
];

export function CustomerStatement(){
  const {id}=useParams();
  const [params,setParams]=useSearchParams();
  const through=params.get('through')??'';
  const result=useResource<Statement>('/companies/'+id+'/statement'+(through?'?'+new URLSearchParams({through}):''));
  const statement=result.data;

  return <div className="page">
    <div className="print-brand">Powerlight Electrical Contracting</div>
    <PageHeader title="Customer statement" description={statement?.customer.name}
      crumb={<><Link to="/customers">Customers</Link><span> / </span><Link to={'/companies/'+id}>{statement?.customer.name??'Customer account'}</Link></>}
      actions={statement&&<button className="button secondary" onClick={()=>window.print()}><Printer size={16}/> Print / PDF</button>}/>
    <section className="panel padded card-heading statement-filter">
      <div><h2>Document dates</h2><p>Current invoice and payment status. A cutoff excludes undated records.</p></div>
      <div className="actions"><Field name="Through date"><input type="date" value={through} onChange={e=>setParams(e.target.value?{through:e.target.value}:{})}/></Field>
        {through&&<button className="button secondary" onClick={()=>setParams({})}>Clear date</button>}</div>
    </section>
    {result.loading?<Loader/>:result.error?<Failure text={result.error} retry={result.reload}/>:statement&&<>
      <section className="panel padded">
        <div className="card-heading"><div><h2>Statement summary</h2><p>{statement.through?'Through '+dateLabel(statement.through):'All document dates'}</p></div></div>
        {statement.customer.address&&<p className="muted">{statement.customer.address}</p>}
        <dl className="facts">
          <div><dt>Invoiced</dt><dd>{moneyLabel(statement.summary.invoiced)}</dd></div>
          <div><dt>Settled</dt><dd>{moneyLabel(statement.summary.settled)}</dd></div>
          <div><dt>Balance due</dt><dd><strong>{moneyLabel(statement.summary.balance)}</strong></dd></div>
        </dl>
        {statement.summary.unknownTotals>0&&<p className="muted">Invoices with unrecorded amounts are excluded from the totals ({statement.summary.unknownTotals}).</p>}
      </section>
      <section className="panel statement-table"><div className="card-heading table-heading"><h2>Invoices and allocated payments</h2></div>
        {statement.rows.length?<Table rows={statement.rows} columns={columns}/>:<Empty title="No invoices in this statement" detail="Approved and recorded customer invoices appear here."/>}
      </section>
    </>}
  </div>;
}
