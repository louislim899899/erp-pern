import { useState } from 'react';
import { ArrowDownLeft,ArrowRight,ArrowUpRight,Banknote,ChartNoAxesCombined,CircleDollarSign,HardHat,ReceiptText,ShoppingBag,UsersRound } from 'lucide-react';
import { Area,AreaChart,Bar,BarChart,CartesianGrid,Cell,Pie,PieChart,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts';
import { Link,useOutletContext } from 'react-router-dom';
import { compactMoney,dateLabel,kinds,moneyLabel,useResource,type DocumentRow,type User } from './api';
import { Badge,Empty,Failure,Loader,PageHeader } from './ui';

type Overview = {
  revenue:string;cost:string;customers:number;orders:number;projects:number;queue:number;
  buckets:{label:string;revenue:string;cost:string;margin:string}[];recent:DocumentRow[];
};
const palette={revenue:'#0180b2',cost:'#7494cb',margin:'#18876c'};
function MoneyIn(){return <span className="money-flow-icon"><Banknote size={19}/><ArrowDownLeft size={11} className="money-flow-arrow"/></span>;}
function MoneyOut(){return <span className="money-flow-icon"><Banknote size={19}/><ArrowUpRight size={11} className="money-flow-arrow"/></span>;}
const periods=[['all','All records'],['month','This month'],['quarter','Last 3 months'],['year','Last 12 months']] as const;

export function RecentDocuments({rows,title='Recent transactions'}:{rows:DocumentRow[];title?:string}){
  return <section className="panel">
    <div className="card-heading table-heading"><div><h2>{title}</h2><p>Project accounting documents</p></div><Link to="/register" className="button secondary">View register <ArrowRight size={14}/></Link></div>
    {!rows.length?<Empty title="No documents in this period" detail="Record a project document or migrate a legacy export."/>:<div className="table-scroll">
      <table><thead><tr><th>Document</th><th>Counterparty / project</th><th>Date</th><th>Amount</th><th>Status</th><th/></tr></thead>
        <tbody>{rows.map(r=><tr key={r.id}><td><Link className="row-link" to={'/documents/'+r.id}>{r.number}</Link><small>{kinds[r.kind]} · {r.direction.toLowerCase()}</small></td>
          <td>{r.company?.name||'Unassigned'}<small>{r.project?.name||'No project'}</small></td><td>{dateLabel(r.date)}</td>
          <td className="amount">{moneyLabel(r.total)}</td><td><Badge status={r.status}/></td><td><Link aria-label={'View '+r.number} className="icon-button" to={'/documents/'+r.id}><ArrowRight size={15}/></Link></td></tr>)}</tbody></table>
    </div>}
  </section>;
}

export function Dashboard(){
  const user=useOutletContext<User>();
  const canManage=user.role==='ADMIN'||user.role==='MANAGER';
  const [range,setRange]=useState('all');
  const [tab,setTab]=useState('Overview');
  const [visible,setVisible]=useState({revenue:true,cost:true,margin:true});
  const response=useResource<Overview>('/overview?range='+range);
  const data=response.data;
  const bars=data?.buckets.map(b=>({...b,revenue:Number(b.revenue),cost:Number(b.cost),margin:Number(b.margin)}))??[];
  const invoiced=data?Number(data.revenue):0,expense=data?Number(data.cost):0;
  const ratio=invoiced+expense?Math.round(invoiced/(invoiced+expense)*100):0;
  const summary=data?[
    {label:'Total revenue',value:compactMoney(data.revenue),caption:'Recorded customer invoices',icon:MoneyIn,color:'teal'},
    {label:'Total expenses',value:compactMoney(data.cost),caption:'Recorded supplier invoices',icon:MoneyOut,color:'blue'},
    {label:'Total customers',value:String(data.customers),caption:'Customers with recorded invoices',icon:UsersRound,color:'green'},
    {label:'Total orders',value:String(data.orders),caption:'Sales and purchase orders',icon:ShoppingBag,color:'amber'},
  ]:[];
  return <div className="page dashboard">
    <PageHeader title="Dashboard" description="Project billing, supplier costs and commercial activity."
      actions={<><select className="period" aria-label="Reporting period" value={range} onChange={e=>setRange(e.target.value)}>{periods.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        <Link className="button primary" to="/documents/new">+ New document</Link></>}/>
    <div className="tabs">{['Overview','Activity'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {response.loading?<Loader/>:response.error?<Failure text={response.error} retry={response.reload}/>:data&&<>
      {tab!=='Activity'&&<div className="stat-grid">{summary.map(m=><div className="panel stat" key={m.label}><div className="stat-top"><span>{m.label}</span><span className={'stat-icon '+m.color}><m.icon size={19}/></span></div><strong>{m.value}</strong><small>{m.caption}</small></div>)}</div>}
      {tab!=='Activity'&&<div className="analytics">
        <section className="panel padded performance">
          <div className="card-heading"><div><h2>Business performance</h2><p>{range==='all'?'Latest six reporting months':'Monthly document totals'} · MYR</p></div><ChartNoAxesCombined size={19}/></div>
          <div className="chart-legend">{(['revenue','cost','margin'] as const).map((key,i)=><button key={key} aria-pressed={visible[key]} onClick={()=>setVisible(v=>({...v,[key]:!v[key]}))}><i style={{background:palette[key]}}/>{['Revenue','Expenses','Billed margin'][i]}</button>)}</div>
          <div className="chart-container">{bars.some(b=>b.revenue||b.cost)?<ResponsiveContainer width="100%" height="100%">
            <AreaChart data={bars} margin={{left:-14,right:7,top:9,bottom:0}}>
              <defs><linearGradient id="powerlight-rev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0180b2" stopOpacity={.15}/><stop offset="100%" stopColor="#0180b2" stopOpacity={0}/></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="#e4edf3" strokeDasharray="4 4"/>
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{fontSize:11,fill:'#5e6d82'}} tickMargin={9}/>
              <YAxis tickFormatter={v=>compactMoney(v).replace('RM ','')} axisLine={false} tickLine={false} tick={{fontSize:11,fill:'#5e6d82'}}/>
              <Tooltip formatter={(value,name)=>[moneyLabel(Number(value)),String(name)]}/>
              {visible.revenue&&<Area type="monotone" name="Revenue" dataKey="revenue" fill="url(#powerlight-rev)" stroke={palette.revenue} strokeWidth={2.8} dot={{r:3}}/>}
              {visible.cost&&<Area type="monotone" name="Expenses" dataKey="cost" fill="none" stroke={palette.cost} strokeWidth={2} dot={{r:2.4}}/>}
              {visible.margin&&<Area type="monotone" name="Billed margin" dataKey="margin" fill="none" stroke={palette.margin} strokeWidth={1.8} strokeDasharray="4 4"/>}
            </AreaChart>
          </ResponsiveContainer>:<Empty title="No invoice totals for this period"/>}</div>
          <div className="signals">
            <Link to="/projects"><HardHat size={16}/><span>Active projects<strong>{data.projects}</strong></span></Link>
            <Link to="/docs/purchase-orders"><ShoppingBag size={16}/><span>Orders<strong>{data.orders}</strong></span></Link>
            <Link to="/docs/approvals"><ReceiptText size={16}/><span>Awaiting approval<strong>{data.queue}</strong></span></Link>
          </div>
        </section>
        <div className="stack side-charts">
          <section className="panel padded">
            <div className="card-heading"><div><h2>Sales performance</h2><p>Customer invoicing by month</p></div><CircleDollarSign size={18}/></div>
            <div className="mini-chart"><ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} margin={{left:0,right:0,top:10,bottom:0}}>
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{fontSize:10,fill:'#5e6d82'}}/>
                <Tooltip formatter={value=>[moneyLabel(Number(value)),'Sales']}/>
                <Bar dataKey="revenue" radius={[7,7,0,0]} maxBarSize={28}>
                  {bars.map((b,i)=><Cell key={b.label+i} fill={i===bars.length-1?'#0180b2':'#b7dced'}/>)}
                </Bar>
              </BarChart>
            </ResponsiveContainer></div>
          </section>
          <section className="panel padded mix-card"><div className="card-heading"><div><h2>Invoice mix</h2><p>Customer and supplier amounts</p></div></div>
            <div className="donut-layout"><div className="donut-chart">
              {invoiced+expense>0?<ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={[{name:'Customer',value:invoiced},{name:'Supplier',value:expense}]} dataKey="value" innerRadius="68%" outerRadius="96%" paddingAngle={3} stroke="none">
                <Cell fill="#0180b2"/><Cell fill="#abd6e9"/></Pie></PieChart></ResponsiveContainer>:<div className="donut-empty"/>}
              <strong>{ratio}%</strong>
            </div><div className="mix-legend"><span><i/> Customer <b>{compactMoney(invoiced)}</b></span><span><i/> Supplier <b>{compactMoney(expense)}</b></span></div></div>
          </section>
        </div>
      </div>}
      {tab==='Overview'&&canManage&&<div className="actions"><Link className="button secondary" to="/finance/receivables">Accounts receivable</Link><Link className="button secondary" to="/finance/payables">Accounts payable</Link><Link className="button secondary" to="/finance/trial">Trial balance</Link></div>}
      <RecentDocuments rows={data.recent} title={tab==='Activity'?'Document activity':'Recent transactions'}/>
    </>}
  </div>;
}
