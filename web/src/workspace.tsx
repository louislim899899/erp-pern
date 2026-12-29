import { ArrowRight,FileText,HardHat,Link2,Plus,Search } from 'lucide-react';
import { useState } from 'react';
import { Link,useNavigate,useOutletContext,useParams,useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import {
  api,dateField,dateLabel,download,message,moneyLabel,useResource,useDuplicateCheck,
  type Company,type Job,type Page,type Project,type User,
} from './api';
import { Badge,Dialog,Empty,Failure,Field,Loader,PageHeader,Pager,Table } from './ui';
import { DocumentRegister } from './documents';
import { manualDocumentTypes, manualDocumentUrl } from './manual-document-types';

export function Projects(){
  const user=useOutletContext<User>();
  const [params,setParams]=useSearchParams();
  const search=params.get('search')??'',page=Number(params.get('page')||'1');
  const result=useResource<Page<Project>>('/projects?'+new URLSearchParams({search,page:String(page),archived:params.get('archived')||'false'}));
  const cols:ColumnDef<Project>[]=[
    {id:'project',header:'Project',cell:({row})=><><Link className="row-link" to={'/projects/'+row.original.id}>{row.original.name}</Link><small>{row.original.reference}</small></>},
    {id:'client',header:'Client',cell:({row})=>row.original.company?.name||'Unassigned'},
    {id:'start',header:'Start date',cell:({row})=>dateLabel(row.original.startDate)},
    {id:'value',header:'Contract value',cell:({row})=><span className="amount">{moneyLabel(row.original.value)}</span>},
    {id:'jobs',header:'BOQ jobs',cell:({row})=>row.original._count?.jobs??0},
    {id:'state',header:'Status',cell:({row})=><Badge status={row.original.archived?'Archived':row.original.status}/>},
    {id:'view',header:'',cell:({row})=><Link aria-label={'View '+row.original.reference} className="icon-button" to={'/projects/'+row.original.id}><ArrowRight size={15}/></Link>},
  ];
  return <div className="page"><PageHeader title="Projects" description="Client projects, work packages and commercial documents." crumb="Projects"
    actions={user.role!=='VIEWER'&&<Link className="button primary" to="/projects/new"><Plus size={16}/> New project</Link>}/>
    <section className="panel"><div className="card-heading table-heading"><div><h2>Project register</h2><p>{result.data?.total??0} projects</p></div><div className="actions">
      <label className="search-input"><Search size={16}/><input aria-label="Search projects" value={search} placeholder="Search projects" onChange={e=>setParams({search:e.target.value,archived:params.get('archived')||'false'},{replace:true})}/></label>
      <select aria-label="Project visibility" value={params.get('archived')||'false'} onChange={e=>setParams({search,archived:e.target.value})}><option value="false">Active</option><option value="true">Archived</option></select></div></div>
      {result.loading?<Loader/>:result.error?<Failure text={result.error} retry={result.reload}/>:<><Table rows={result.data?.items??[]} columns={cols}/><Pager total={result.data?.total??0} page={page} size={12} onPage={p=>setParams({search,page:String(p),archived:params.get('archived')||'false'})}/></>}
    </section></div>;
}

function flattenJobs(jobs:Job[]) {
  const byParent=new Map<string,Job[]>();
  const ids=new Set(jobs.map(j=>j.id));
  jobs.forEach(j=>{const parent=j.parentId&&ids.has(j.parentId)?j.parentId:'';byParent.set(parent,[...(byParent.get(parent)??[]),j]);});
  const visited=new Set<string>();
  const output:(Job&{depth:number})[]=[];
  function visit(job:Job,depth:number) {
    if(visited.has(job.id))return;
    visited.add(job.id);output.push({...job,depth});
    for(const child of byParent.get(job.id)??[])visit(child,depth+1);
  }
  for(const root of byParent.get('')??[])visit(root,0);
  for(const job of jobs)visit(job,0);
  return output;
}

export function ProjectView(){
  const {id}=useParams();
  const user=useOutletContext<User>();
  const [params,setParams]=useSearchParams();
  const [modal,setModal]=useState<'job'|'members'|'document'|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const result=useResource<Project>('/projects/'+id);
  const users=useResource<User[]>(modal==='members'?'/users':null);
  const [editingJob,setEditingJob]=useState<Job|null>(null);
  const tab=params.get('tab')||'Overview';
  if(result.loading)return <Loader/>;
  if(!result.data)return <Failure text={result.error??'Project unavailable.'} retry={result.reload}/>;
  const r=result.data;
  const jobs=r.jobs??[],activeJobs=jobs.filter(j=>j.status!=='Archived');
  const finished=activeJobs.filter(j=>j.status==='Completed'||Number(j.progress)===100).length;
  const percentage=activeJobs.length?Math.round(100*finished/activeJobs.length):0;
  const write=user.role!=='VIEWER'&&!r.archived;
  const manage=user.role==='ADMIN'||user.role==='MANAGER';
  async function mutate(operation:()=>Promise<unknown>){
    setError('');setBusy(true);
    try{await operation();setModal(null);setEditingJob(null);result.reload();}
    catch(e){setError(message(e));}finally{setBusy(false);}
  }
  const cols:ColumnDef<Job&{depth:number}>[]=[
    {id:'job',header:'Work package',cell:({row})=><div style={{paddingLeft:Math.min(4,row.original.depth)*16}}><strong>{row.original.boq} {row.original.name}</strong><small>{row.original.reference}</small></div>},
    {id:'quantity',header:'Quantity',cell:({row})=>[row.original.quantity,row.original.unit].filter(Boolean).join(' ')||'—'},
    {id:'cost',header:'Estimated cost',cell:({row})=>moneyLabel(row.original.cost)},
    {id:'progress',header:'Progress',cell:({row})=>Number(row.original.progress)+'%'},
    {id:'status',header:'Status',cell:({row})=><Badge status={row.original.status}/>},
    {id:'action',header:'',cell:({row})=>write&&<button className="button secondary" onClick={()=>setEditingJob(row.original)}>Update</button>},
  ];
  return <div className="page">
    <PageHeader title={r.name} description={r.reference+' · '+(r.company?.name??'Unassigned client')} crumb={<Link to="/projects">Projects</Link>}
      actions={<>{manage&&<button className="button secondary" onClick={()=>setModal('members')}>Assign staff</button>}
        {write&&<><Link className="button secondary" to={'/projects/'+r.id+'/edit'}>Edit project</Link><button className="button primary" onClick={()=>setModal('document')}><Plus size={15}/> New document</button></>}</>}/>
    <div className="tabs">{['Overview','BOQ & jobs','Documents','Attachments'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setParams(t==='Overview'?{}:{tab:t,projectId:r.id})}>{t}</button>)}</div>
    {error&&!modal&&!editingJob&&<Failure text={error}/>}
    {tab==='Overview'&&<div className="detail-grid">
      <div className="stack"><section className="panel padded"><div className="card-heading"><h2>Project information</h2><Badge status={r.archived?'Archived':r.status}/></div>
        <dl className="facts"><div><dt>Client</dt><dd>{r.company?.name||'—'}</dd></div><div><dt>Project reference</dt><dd>{r.reference}</dd></div>
          <div><dt>Start date</dt><dd>{dateLabel(r.startDate)}</dd></div><div><dt>End date</dt><dd>{dateLabel(r.endDate)}</dd></div><div><dt>Site address</dt><dd>{r.address||'—'}</dd></div><div><dt>Assigned staff</dt><dd>{r.memberships?.map(m=>m.user.name).join(', ')||'—'}</dd></div>
        </dl>{r.description&&<p className="record-note">{r.description}</p>}
      </section>
      <section className="panel padded"><div className="card-heading"><h2>Work packages</h2><button className="button secondary" onClick={()=>setParams({tab:'BOQ & jobs'})}>View BOQ</button></div>
        {jobs.length?jobs.slice(0,4).map(j=><div className="activity-row" key={j.id}><HardHat size={16}/><span>{j.boq} {j.name}</span><Badge status={j.status}/></div>):<Empty title="No job lines yet"/>}
      </section>
      {!!r.costs?.length&&<section className="panel padded"><h2>Project cost records</h2>{r.costs.map(c=><div className="activity-row" key={c.id}><span>{c.name}</span><strong>{moneyLabel(c.amount)}</strong></div>)}</section>}
      </div>
      <div className="stack"><section className="panel padded"><h2>Project financials</h2><div className="totals">
        <div><span>Contract value</span><strong>{moneyLabel(r.value)}</strong></div>
        <div><span>Customer invoices</span><strong>{moneyLabel(r.invoiced)}</strong></div>
        <div><span>Supplier invoices</span><strong>{moneyLabel(r.supplierBills)}</strong></div>
        <div className="total"><span>Billed margin</span><strong>{moneyLabel(Number(r.invoiced??0)-Number(r.supplierBills??0))}</strong></div>
      </div></section>
      <section className="panel padded"><h2>Work completion</h2><div className="totals"><div><strong>{percentage}% complete</strong><small>{finished} of {activeJobs.length} jobs</small></div><progress value={percentage} max={100}/></div></section></div>
    </div>}
    {tab==='BOQ & jobs'&&<div className="stack"><section className="panel"><div className="card-heading table-heading"><h2>Bill of quantities</h2>{write&&<button className="button primary" onClick={()=>setModal('job')}><Plus size={15}/> Add job</button>}</div>
      <Table rows={flattenJobs(jobs)} columns={cols}/>
    </section>{jobs.some(j=>j.documentLinks?.length)&&<section className="panel padded"><h2>Linked job documents</h2>{jobs.flatMap(j=>j.documentLinks?.map(l=><div className="activity-row" key={j.id+l.document.id+l.groupNo}><Link2 size={16}/><span>{j.boq} {j.name}<small>{l.groupNo?'Supplier group '+l.groupNo:'Direct link'}</small></span><Link className="row-link" to={'/documents/'+l.document.id}>{l.document.number}</Link></div>)??[])}</section>}</div>}
    {tab==='Documents'&&<DocumentRegister/>}
    {tab==='Attachments'&&<section className="panel padded"><h2>Project evidence</h2>{write&&<form className="actions" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const file=(form.elements.namedItem('file') as HTMLInputElement).files?.[0];if(!file)return;const body=new FormData();body.append('file',file);void mutate(async()=>{await api.post('/projects/'+r.id+'/attachments',body);form.reset();});}}><input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg" required/><button className="button secondary" disabled={busy}>Upload file</button></form>}{r.attachments?.length?r.attachments.map(f=><div className="activity-row" key={f.id}><FileText size={17}/><span>{f.name}<small>{f.category}</small></span>{(f.available||f.storageKey)?<button className="button secondary" onClick={()=>download('/attachments/'+f.id+'/download',f.name).catch(e=>setError(message(e)))}>Download</button>:<span className="tag">Metadata only</span>}</div>):<Empty title="No attached project files"/>}</section>}
    {modal==='document'&&<Dialog title="Choose a document to create" close={()=>setModal(null)}><div className="scan-type-list">{manualDocumentTypes.map(type=><Link key={type.label} className="button secondary" to={manualDocumentUrl(type,r.id)}>{type.label}</Link>)}</div></Dialog>}
    {modal==='job'&&<Dialog title="Add BOQ job" close={()=>setModal(null)}><form className="form-grid" onSubmit={e=>{
      e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));
      void mutate(()=>api.post('/projects/'+id+'/jobs',{...data,quantity:data.quantity||null,cost:data.cost||null,parentId:data.parentId||null}));
    }}><Field name="BOQ reference"><input name="boq" maxLength={100}/></Field><Field name="Job name" wide><input name="name" required maxLength={200}/></Field>
      <Field name="Unit"><input name="unit" placeholder="m / ea / lot"/></Field><Field name="Quantity"><input type="number" step=".000001" min="0" name="quantity"/></Field>
      <Field name="Estimated cost"><input type="number" step=".01" min="0" name="cost"/></Field><Field name="Parent job"><select name="parentId"><option value="">Top level</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.name}</option>)}</select></Field>
      {error&&<Failure text={error}/>}<div className="actions wide form-actions"><button className="button primary" disabled={busy}>Add job</button></div></form></Dialog>}
    {modal==='members'&&<Dialog title="Assign project staff" close={()=>setModal(null)}><form className="stack" onSubmit={e=>{
      e.preventDefault();const ids=new FormData(e.currentTarget).getAll('staff');
      void mutate(()=>api.patch('/projects/'+id+'/members',{userIds:ids}));
    }}>{users.loading?<Loader/>:users.error?<Failure text={users.error}/>:users.data?.filter(u=>u.active).map(u=><label className="check-line" key={u.id}><input type="checkbox" name="staff" value={u.id} defaultChecked={r.memberships?.some(m=>m.user.id===u.id)}/>{u.name}<small>{u.role.toLowerCase()}</small></label>)}
      {error&&<Failure text={error}/>}<button className="button primary" disabled={busy||!users.data}>Save assignments</button></form></Dialog>}
    {editingJob&&<Dialog title="Update job progress" close={()=>setEditingJob(null)}><form className="stack" onSubmit={e=>{
      e.preventDefault();const progress=Number(new FormData(e.currentTarget).get('progress'));
      void mutate(()=>api.patch('/jobs/'+editingJob.id,{progress}));
    }}><Field name="Completion percentage"><input name="progress" type="number" min="0" max="100" step=".1" defaultValue={editingJob.progress} required/></Field>
      {error&&<Failure text={error}/>}<button className="button primary" disabled={busy}>Save progress</button></form></Dialog>}
  </div>;
}

type ProjectInput={name:string;reference:string;companyId:string;startDate:string;endDate:string;status:string;value:string;description:string;address:string};
export function ProjectForm({edit=false}:{edit?:boolean}){
  const{id}=useParams();
  const response=useResource<Project>(edit?'/projects/'+id:null);
  if(response.loading)return <Loader/>;
  if(response.error)return <Failure text={response.error}/>;
  return <ProjectEditor key={id} project={response.data}/>;
}
function ProjectEditor({project}:{project?:Project}){
  const navigate=useNavigate();
  const companies=useResource<Page<Company>>('/companies?size=100');
  const [error,setError]=useState('');
  const {register,handleSubmit,watch,formState:{isSubmitting}}=useForm<ProjectInput>({defaultValues:{
    name:project?.name||'',reference:project?.reference||'',companyId:project?.companyId||'',startDate:dateField(project?.startDate),
    endDate:dateField(project?.endDate),status:project?.status||'In progress',value:project?.value||'',description:project?.description||'',address:project?.address||'',
  }});
  const reference=watch('reference')?.trim()??'';
  const referenceCheck=useDuplicateCheck(reference&&reference.length<=200?'/projects/check-reference?'+new URLSearchParams({reference,...(project?{excludeId:project.id}:{})}):null);
  const save=handleSubmit(async form=>{
    if(referenceCheck.exists||referenceCheck.checking)return;
    setError('');
    try{
      const data={...form,companyId:form.companyId||null,startDate:form.startDate||null,endDate:form.endDate||null,value:form.value||null};
      const res=project?await api.patch<Project>('/projects/'+project.id,data):await api.post<Project>('/projects',data);
      navigate('/projects/'+res.data.id);
    }catch(e){setError(message(e));}
  });
  return <div className="page"><PageHeader title={project?'Edit project':'New project'} crumb={<Link to="/projects">Projects</Link>} actions={<button className="button primary" form="project-form" disabled={isSubmitting||referenceCheck.exists||referenceCheck.checking}>Save project</button>}/>
    {error&&<Failure text={error}/>}<form className="panel padded form-grid" id="project-form" onSubmit={save}>
      <Field name="Project reference"><input {...register('reference')} required maxLength={200} aria-invalid={referenceCheck.exists} aria-describedby={referenceCheck.exists?'project-reference-error':undefined}/>{referenceCheck.exists&&<span id="project-reference-error" className="field-error" role="alert">This project reference already exists.</span>}{referenceCheck.error&&<span className="field-error">Unable to check the reference. It will be checked when you save.</span>}</Field><Field name="Project name"><input {...register('name')} required/></Field>
      <Field name="Client"><select {...register('companyId')}><option value="">Choose client</option>{companies.data?.items.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></Field>
      <Field name="Status"><select {...register('status')}>{[...new Set(['Pending','In progress','Completed','Cancelled',project?.status].filter(Boolean))].map(s=><option key={s}>{s}</option>)}</select></Field>
      <Field name="Start date"><input type="date" {...register('startDate')}/></Field><Field name="End date"><input type="date" {...register('endDate')}/></Field>
      <Field name="Contract value (MYR)"><input type="number" step=".01" min="0" {...register('value')}/></Field>
      <Field name="Site address" wide><textarea {...register('address')}/></Field><Field name="Description" wide><textarea {...register('description')}/></Field>
    </form></div>;
}

export function Companies({category}:{category?:'Customer'|'Supplier'}){
  const user=useOutletContext<User>();
  const manage=user.role==='ADMIN'||user.role==='MANAGER';
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(1);
  const [edit,setEdit]=useState<Company|'new'|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const query=new URLSearchParams({search,page:String(page),...(category?{category}:{})});
  const result=useResource<Page<Company>>('/companies?'+query);
  const rows:ColumnDef<Company>[]=[
    {accessorKey:'name',header:'Company',cell:({row})=><><Link className="row-link" to={'/companies/'+row.original.id}>{row.original.name}</Link><small>{row.original.category}</small></>},
    {accessorKey:'email',header:'Email',cell:({row})=>row.original.email||'—'},
    {accessorKey:'phone',header:'Phone',cell:({row})=>row.original.phone||'—'},
    {id:'actions',header:'',cell:({row})=><div className="actions">
      {manage&&row.original.category!=='Supplier'&&category!=='Supplier'&&<Link className="button secondary" to={'/companies/'+row.original.id+'/statement'} aria-label={'Statement for '+row.original.name}>Statement</Link>}
      {user.role!=='VIEWER'&&<button className="button secondary" onClick={()=>setEdit(row.original)}>Edit</button>}
    </div>},
  ];
  const initial=edit&&edit!=='new'?edit:undefined;
  const title=category==='Customer'?'Customers':category==='Supplier'?'Suppliers':'Companies';
  return <div className="page"><PageHeader title={title} description="Client and supplier contacts for project accounting." crumb={title}
    actions={user.role!=='VIEWER'&&<button className="button primary" onClick={()=>setEdit('new')}><Plus size={16}/> Add company</button>}/>
    <section className="panel"><div className="card-heading table-heading"><h2>{title} register</h2><label className="search-input"><Search size={16}/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Search companies" aria-label="Search companies"/></label></div>
    {result.loading?<Loader/>:result.error?<Failure text={result.error} retry={result.reload}/>:<><Table rows={result.data?.items??[]} columns={rows}/><Pager total={result.data?.total??0} page={page} size={12} onPage={setPage}/></>}</section>
    {edit&&<Dialog title={initial?'Edit company':'Add company'} close={()=>{setEdit(null);setError('');}}><form className="form-grid" onSubmit={async e=>{
      e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));setBusy(true);setError('');
      try{initial?await api.patch('/companies/'+initial.id,data):await api.post('/companies',data);setEdit(null);result.reload();}
      catch(err){setError(message(err));}finally{setBusy(false);}
    }}><Field name="Company name" wide><input name="name" defaultValue={initial?.name} required maxLength={200}/></Field>
      <Field name="Type"><select name="category" defaultValue={initial?.category||category||'Both'}><option>Both</option><option>Customer</option><option>Supplier</option></select></Field>
      <Field name="Email"><input type="email" name="email" defaultValue={initial?.email||''}/></Field><Field name="Phone"><input name="phone" defaultValue={initial?.phone||''}/></Field>
      <Field name="Address" wide><textarea name="address" defaultValue={initial?.address||''}/></Field><Field name="Notes" wide><textarea name="notes" defaultValue={initial?.notes||''}/></Field>
      {error&&<Failure text={error}/>}<div className="actions form-actions wide"><button className="button primary" disabled={busy}>Save company</button></div></form></Dialog>}
  </div>;
}
export function CompanyDetail(){
  const {id}=useParams();
  const user=useOutletContext<User>();
  const manage=user.role==='ADMIN'||user.role==='MANAGER';
  const result=useResource<Company>('/companies/'+id);
  if(result.loading)return <Loader/>;
  if(!result.data)return <Failure text={result.error||'Company not found.'}/>;
  const c=result.data;
  return <div className="page"><PageHeader title={c.name} description={c.category} crumb={<Link to="/customers">Companies</Link>} actions={<>
    <Link className="button secondary" to={'/register?companyId='+c.id}>Accounting documents</Link>
    {manage&&c.category!=='Supplier'&&<Link className="button primary" to={'/companies/'+c.id+'/statement'}>Customer statement</Link>}
  </>}/>
    <section className="panel padded"><h2>Contact information</h2><dl className="facts"><div><dt>Email</dt><dd>{c.email||'—'}</dd></div><div><dt>Phone</dt><dd>{c.phone||'—'}</dd></div><div><dt>Address</dt><dd>{c.address||'—'}</dd></div><div><dt>Notes</dt><dd>{c.notes||'—'}</dd></div></dl></section>
  </div>;
}
