import {
  Bell,BookOpen,Calculator,ContactRound,ChevronDown,ChevronRight,ClipboardCheck,FileText,HardHat,LayoutDashboard,LogOut,
  Menu,Package,Search,Settings,ShoppingCart,Truck,UsersRound,Zap,
} from 'lucide-react';
import { lazy,Suspense,useEffect,useLayoutEffect,useState,type FormEvent } from 'react';
import { Link,NavLink,Outlet,Route,Routes,useLocation,useNavigate } from 'react-router-dom';
import { api,message,useResource,type DocumentRow,type Page,type User } from './api';
import { DocumentDetail,DocumentForm,DocumentRegister } from './documents';
import { Admin,Finance,Inventory } from './operations';
import { Companies,CompanyDetail,ProjectForm,ProjectView,Projects } from './workspace';
import { CustomerStatement } from './customer-statement';
import { Workforce } from './workforce';
import { InvoiceInbox,InvoiceReview } from './invoice-intake';
import { Dialog,Empty,Failure,Field,Loader,PageHeader } from './ui';

const Dashboard=lazy(()=>import('./dashboard').then(module=>({default:module.Dashboard})));

const sales=[['Quotations','/docs/quotations'],['Sales orders','/docs/sales-orders'],['Delivery orders','/docs/delivery-orders'],['Sales invoices','/docs/sales-invoices'],['Customer payments','/docs/customer-payments']];
const purchase=[['Purchase requisitions','/docs/requisitions'],['Purchase orders','/docs/purchase-orders'],['Goods received notes','/docs/goods-received'],['Supplier invoices','/docs/supplier-invoices'],['Supplier payments','/docs/supplier-payments']];
const inventory=[['Products','/inventory/products'],['Warehouses','/inventory/warehouses'],['Stock levels','/inventory/stock'],['Stock movements','/inventory/movements']];
const finance=[['Chart of accounts','/finance/accounts'],['Journal entries','/finance/journals'],['General ledger','/finance/ledger'],['Trial balance','/finance/trial'],['Financial reports','/finance/statements'],['Accounts receivable','/finance/receivables'],['Accounts payable','/finance/payables'],['Expenses','/docs/expenses']];

function Brand(){return <div className="brand"><span className="brand-mark"><Zap size={20} strokeWidth={2.3}/></span><span><strong>Powerlight</strong><small>Electrical Contracting</small></span></div>;}

export function App(){
  const [user,setUser]=useState<User|null>(null);
  const [loading,setLoading]=useState(true);
  const navigate=useNavigate();
  const location=useLocation();
  useLayoutEffect(()=>{
    if(!user){document.title='Sign in | Powerlight ERP';return;}
    const titles:Record<string,string>={
      '/':'Dashboard','/register':'Document register','/invoice-intake':'Invoice scanning',
      '/projects':'Projects','/projects/new':'New project','/customers':'Customers','/suppliers':'Suppliers',
      '/account':'Your account','/documents/new':'New document',
    };
    const links=[...sales,...purchase,...inventory,...finance,
      ['Approval queue','/docs/approvals'],['Employees','/workforce/employees'],['Departments','/workforce/departments'],
      ['Attendance','/workforce/attendance'],['Leave requests','/workforce/leave'],['Payroll','/workforce/payroll'],
      ['Staff access','/settings/staff'],['Audit activity','/settings/audit'],['Legacy imports','/settings/imports']];
    const path=location.pathname;
    const name=titles[path]??links.find(([,link])=>link===path)?.[0]??
      (/^\/documents\/[^/]+\/edit$/.test(path)?'Edit document':/^\/documents\/[^/]+$/.test(path)?'Document details':
       /^\/projects\/[^/]+\/edit$/.test(path)?'Edit project':/^\/projects\/[^/]+$/.test(path)?'Project details':
       /^\/companies\/[^/]+\/statement$/.test(path)?'Customer statement':/^\/companies\/[^/]+$/.test(path)?'Company details':
       /^\/invoice-intake\/[^/]+$/.test(path)?'Invoice review':'Page not found');
    document.title=name+' | Powerlight ERP';
  },[location.pathname,location.search,user]);
  useEffect(()=>{
    let active=true;
    api.get<User>('/auth/me').then(r=>{if(active)setUser(r.data);}).catch(()=>{}).finally(()=>{if(active)setLoading(false);});
    const interceptor=api.interceptors.response.use(value=>value,error=>{
      if(error.response?.status===401&&error.config?.url!=='/auth/login')setUser(null);
      return Promise.reject(error);
    });
    return()=>{active=false;api.interceptors.response.eject(interceptor);};
  },[]);
  if(loading)return <main className="login-scene"><Loader/></main>;
  if(!user)return <SignIn done={u=>{setUser(u);navigate('/');}}/>;
  const manage=user.role==='ADMIN'||user.role==='MANAGER';
  const end=async()=>{await api.post('/auth/logout');setUser(null);navigate('/');};
  return <Routes><Route element={<Shell user={user} logout={end}/>}>
    <Route index element={<Dashboard/>}/>
    <Route path="register" element={<DocumentRegister key="register"/>}/>
    {user.role!=='VIEWER'&&<><Route path="invoice-intake" element={<InvoiceInbox/>}/><Route path="invoice-intake/:id" element={<InvoiceReview/>}/></>}
    <Route path="docs/:catalog" element={<RegisterRoute/>}/>
    <Route path="documents/new" element={<DocumentForm/>}/>
    <Route path="documents/:id" element={<DetailRoute/>}/>
    <Route path="documents/:id/edit" element={<DocumentForm edit/>}/>
    <Route path="projects" element={<Projects/>}/>
    <Route path="projects/new" element={<ProjectForm/>}/>
    <Route path="projects/:id" element={<ProjectView/>}/>
    <Route path="projects/:id/edit" element={<ProjectForm edit/>}/>
    <Route path="customers" element={<Companies key="customers" category="Customer"/>}/>
    <Route path="suppliers" element={<Companies key="suppliers" category="Supplier"/>}/>
    <Route path="companies/:id" element={<CompanyDetail/>}/>
    {manage&&<Route path="companies/:id/statement" element={<CustomerStatement/>}/>}
    {(['products','warehouses','stock','movements'] as const).map(mode=><Route key={mode} path={'inventory/'+mode} element={<Inventory mode={mode} key={mode}/>}/>)}
    {manage&&(['accounts','journals','ledger','trial','statements','receivables','payables'] as const).map(mode=><Route key={mode} path={'finance/'+mode} element={<Finance mode={mode} key={mode}/>}/>)}
    {manage&&(['staff','audit','imports'] as const).map(mode=><Route key={mode} path={'settings/'+mode} element={<Admin mode={mode} key={mode}/>}/>)}
    {user.role==='ADMIN'&&(['employees','departments','attendance','leave','payroll'] as const).map(mode=><Route key={mode} path={'workforce/'+mode} element={<Workforce mode={mode} key={mode}/>}/>)}
    <Route path="account" element={<div className="page"><PageHeader title="Your account" crumb="Account"/><section className="panel padded"><h2>{user.name}</h2><dl className="facts"><div><dt>Email</dt><dd>{user.email}</dd></div><div><dt>Workspace</dt><dd>Powerlight</dd></div><div><dt>Role</dt><dd>{user.role.toLowerCase()}</dd></div></dl></section></div>}/>
    <Route path="*" element={<Empty title="Page not found" action={<Link to="/" className="button secondary">Back to dashboard</Link>}/>}/>
  </Route></Routes>;
}
function RegisterRoute(){
  const {pathname}=useLocation();
  const catalog=pathname.split('/').at(-1);
  return <DocumentRegister key={catalog} catalog={catalog}/>;
}
function DetailRoute(){
  const {pathname}=useLocation();
  return <DocumentDetail key={pathname}/>;
}

function SignIn({done}:{done:(user:User)=>void}){
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function signIn(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setError('');setBusy(true);
    try {const response=await api.post<User>('/auth/login',Object.fromEntries(new FormData(e.currentTarget)));done(response.data);}
    catch(err){setError(message(err));}finally{setBusy(false);}
  }
  return <main className="login-scene">
    <div className="login-decor" aria-hidden="true"><Zap size={218} strokeWidth={.6}/></div>
    <section className="login-card panel"><Brand/><h1>Sign in</h1><p>Access the Powerlight workspace.</p>
      <form className="stack" onSubmit={signIn}><Field name="Work email"><input type="email" name="email" placeholder="you@company.com" autoComplete="username" required/></Field>
        <Field name="Password"><input type="password" name="password" autoComplete="current-password" required/></Field>
        {error&&<Failure text={error}/>}<button className="button primary" disabled={busy}>{busy?'Signing in…':'Sign in'}</button></form>
    </section>
  </main>;
}

function Shell({user,logout}:{user:User;logout:()=>Promise<void>}){
  const location=useLocation();
  const [mobile,setMobile]=useState(false);
  const [groups,setGroups]=useState<string[]>([]);
  const [dialog,setDialog]=useState<'search'|'notifications'|'account'|null>(null);
  const [query,setQuery]=useState('');
  const [error,setError]=useState('');
  const manage=user.role==='ADMIN'||user.role==='MANAGER';
  const notices=useResource<{id:string;number:string;kind:string}[]>('/notifications');
  const search=useResource<Page<DocumentRow>>(dialog==='search'&&query.trim().length>=2?'/documents?size=8&search='+encodeURIComponent(query.trim()):null);
  useEffect(()=>{setDialog(null);setMobile(false);window.scrollTo(0,0);},[location.pathname]);
  useEffect(()=>{
    const handler=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setDialog('search');}};
    window.addEventListener('keydown',handler);
    return()=>window.removeEventListener('keydown',handler);
  },[]);
  function group(name:string,Icon:typeof Zap,links:string[][]){
    const current=links.some(([,path])=>location.pathname===path);
    const expanded=groups.includes(name)||current&&!groups.includes('!'+name);
    return <section className="nav-group"><button aria-expanded={expanded} className={'nav-link '+(current?'group-active':'')} onClick={()=>{
      setGroups(prev=>[...prev.filter(x=>x!==name&&x!=='!'+name),expanded?'!'+name:name]);
    }}><Icon size={18}/><span>{name}</span>{expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</button>
      {expanded&&<div className="nav-sub">{links.map(([label,path])=><NavLink to={path} key={path}>{label}</NavLink>)}</div>}</section>;
  }
  return <div className="erp-shell">
    {mobile&&<button className="drawer-scrim" aria-label="Close navigation" onClick={()=>setMobile(false)}/>}
    <aside className={'sidebar'+(mobile?' mobile-open':'')}>
      <Link to="/" aria-label="Powerlight dashboard"><Brand/></Link>
      <nav aria-label="Main navigation">
        <div className="nav-section">Workspace</div>
        <NavLink className="nav-link" to="/" end><LayoutDashboard size={18}/>Dashboard</NavLink>
        <NavLink className="nav-link" to="/projects"><HardHat size={18}/>Projects</NavLink>
        <NavLink className="nav-link" to="/register"><FileText size={18}/>Document register</NavLink>
        {group('Sales',ShoppingCart,sales)}
        {group('Purchasing',Truck,purchase)}
        {group('Inventory',Package,inventory)}
        <NavLink className="nav-link" to="/customers"><UsersRound size={18}/>Customers</NavLink>
        <NavLink className="nav-link" to="/suppliers"><Truck size={18}/>Suppliers</NavLink>
        {manage&&group('Finance & Accounting',Calculator,finance)}
        <NavLink className="nav-link" to="/docs/approvals"><ClipboardCheck size={18}/>Approvals{Boolean(notices.data?.length)&&<span className="nav-count">{notices.data?.length}</span>}</NavLink>
        {user.role==='ADMIN'&&group('Human Resources',ContactRound,[['Employees','/workforce/employees'],['Departments','/workforce/departments'],['Attendance','/workforce/attendance'],['Leave management','/workforce/leave'],['Payroll','/workforce/payroll']])}
        {manage&&group('Settings',Settings,[['Staff access','/settings/staff'],['Audit activity','/settings/audit'],['Legacy imports','/settings/imports']])}
      </nav>
      <div className="sidebar-bottom"><div className="workspace-card"><span className="workspace-icon"><BookOpen size={17}/></span><div><strong>Powerlight workspace</strong><small>Project accounting</small></div></div></div>
    </aside>
    <div className="erp-main">
      <header className="topbar"><button className="icon-button mobile-toggle" aria-label="Toggle navigation" aria-expanded={mobile} onClick={()=>setMobile(!mobile)}><Menu size={21}/></button>
        <button className="search-trigger" onClick={()=>setDialog('search')}><Search size={17}/><span>Search documents</span><kbd>⌘ K</kbd></button>
        <div className="topbar-right"><button className="icon-button notification" aria-label="Notifications" onClick={()=>{notices.reload();setDialog('notifications');}}><Bell size={19}/>{Boolean(notices.data?.length)&&<i/>}</button>
          <button className="profile" aria-label="Account menu" onClick={()=>setDialog('account')}><span className="avatar">{user.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span>
            <span className="profile-label"><strong>{user.name}</strong><small>{user.role.toLowerCase()}</small></span><ChevronDown size={15}/></button></div>
      </header>
      <main className="main-content"><Suspense fallback={<Loader/>}><Outlet context={user}/></Suspense></main>
    </div>
    {dialog==='search'&&<Dialog title="Search documents" close={()=>setDialog(null)}>
      <label className="search-input full"><Search size={17}/><input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Document number, company or project" aria-label="Search document number, company or project"/></label>
      {search.loading?<Loader/>:search.error?<Failure text={search.error}/>:search.data?.items?.length?search.data.items.map(row=><Link className="activity-row row-link" key={row.id} to={'/documents/'+row.id}><FileText size={16}/><span>{row.number}<small>{row.company?.name??row.kind}</small></span><ChevronRight size={14}/></Link>)
        :<p className="muted">{query.trim().length<2?'Enter at least two characters.':'No documents found.'}</p>}
    </Dialog>}
    {dialog==='notifications'&&<Dialog title="Approval notifications" close={()=>setDialog(null)}>{notices.loading?<Loader/>:notices.data?.length?notices.data.map(n=><Link key={n.id} to={'/documents/'+n.id} className="activity-row row-link"><ClipboardCheck size={17}/><span>{n.number}<small>Pending approval</small></span><ChevronRight size={14}/></Link>):<Empty title="You’re caught up" detail="New approvals will appear here."/>}</Dialog>}
    {dialog==='account'&&<Dialog title={user.name} close={()=>{setDialog(null);setError('');}}><div className="stack">
      <span className="muted">{user.email}</span>
      {error&&<Failure text={error}/>}
      <div className="actions"><Link className="button secondary" to="/account"><Settings size={15}/> Account</Link>
        <button className="button secondary" onClick={()=>logout().catch(err=>setError(message(err)))}><LogOut size={15}/> Sign out</button></div>
    </div></Dialog>}
  </div>;
}
