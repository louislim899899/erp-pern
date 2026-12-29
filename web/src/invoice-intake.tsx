import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, dateLabel, message, useResource, useDuplicateCheck, type Company, type Page, type Project } from './api';
import { scanType, scanUrl } from './scan-types';
import { Badge, Dialog, Failure, Field, Loader, PageHeader } from './ui';

type Line = { description: string; quantity: string | number | null; unit_price: string | number | null; amount: string | number | null };
type Extraction = { invoice_number?: string; invoice_date?: string; supplier?: { name?: string; registration_number?: string }; items?: Line[]; subtotal?: number | string | null; tax?: number | string | null; total?: number | string | null; confidence?: Record<string, number>; arithmetic_corrections?: string[]; arithmetic_valid?: boolean; extraction_error?: string };
type Intake = { id: string; name: string; kind: string; direction: string; mediaType: string; status: string; result: Extraction | null; error: string | null; projectId: string | null; documentId: string | null; version: number; createdAt: string };

export function InvoiceInbox() {
  const [params] = useSearchParams();
  const type = scanType(params.get('kind'),params.get('direction'));
  const records = useResource<Intake[]>('/invoice-intake?'+new URLSearchParams({kind:type.kind,direction:type.direction}), true);
  const projects = useResource<Page<Project>>('/projects?size=100');
  const [files, setFiles] = useState<File[]>([]);
  const [projectId, setProjectId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [inputKey, setInputKey] = useState(0);
  const [dragging, setDragging] = useState(false);
  function addFiles(next: File[]) { setFiles(previous => [...previous, ...next]); setError(''); }
  const hasPending = records.data?.some(row => row.status === 'QUEUED' || row.status === 'PROCESSING') ?? false;
  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setInterval(records.reload, 5000);
    return () => window.clearInterval(timer);
  }, [hasPending, records.reload]);
  async function upload(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true);
    const body = new FormData();
    files.forEach(file => body.append('files', file));
    if (files.length > 10) { setError('Upload up to 10 files at a time.'); setBusy(false); return; }
    body.append('kind',type.kind); body.append('direction',type.direction);
    if (projectId) body.append('projectId', projectId);
    try { await api.post('/invoice-intake', body); setFiles([]); setInputKey(key => key + 1); records.reload(); }
    catch (err) { setError(message(err)); } finally { setBusy(false); }
  }
  return <div className="page"><PageHeader title={type.label+" scanning"} description={"Upload and review "+type.label.toLowerCase()+"."} crumb={<Link to="/register">Document register</Link>}/>
    <section className="panel padded"><h2>Upload {type.label.toLowerCase()}</h2><form className="form-grid" onSubmit={upload}>
      <div className={"wide scan-dropzone"+(dragging?" dragging":"")} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);addFiles(Array.from(event.dataTransfer.files));}}><Field name="Document files"><input key={inputKey} type="file" accept=".pdf,.png,.jpg,.jpeg" multiple onChange={event=>{addFiles(Array.from(event.target.files ?? []));setInputKey(key=>key+1);}}/></Field><p>Drag and drop up to 10 PDF, PNG or JPEG files here, or choose files above.</p>{files.map((file,index)=><div className="scan-file" key={index}><span>{file.name}</span><button type="button" className="button secondary" aria-label={"Remove "+file.name} onClick={()=>setFiles(current=>current.filter((_,i)=>i!==index))}>Remove</button></div>)}</div>
      <Field name="Project"><select value={projectId} onChange={event => setProjectId(event.target.value)}><option value="">Select during review</option>{projects.data?.items.map(project => <option key={project.id} value={project.id}>{project.reference} · {project.name}</option>)}</select></Field>
      <div className="actions form-actions wide"><button className="button primary" disabled={busy || !files.length}>{busy ? 'Uploading…' : 'Upload documents'}</button></div>
    </form>{error && <Failure text={error}/>}</section>
    <section className="panel padded"><div className="card-heading"><h2>{type.label} inbox</h2><button className="button secondary" onClick={records.reload}>Refresh</button></div>
      {records.error && records.data && <Failure text={records.error} retry={records.reload}/>}
      {records.loading && !records.data ? <Loader/> : records.error && !records.data ? <Failure text={records.error} retry={records.reload}/> : !records.data?.length ? <p className="muted">No documents uploaded yet.</p> : records.data.map(row => <div className="activity-row" key={row.id}><span><Link className="row-link" to={'/invoice-intake/'+row.id}>{row.name}</Link><small>{dateLabel(row.createdAt)}{row.error ? ' · '+row.error : ''}</small></span><Badge status={row.status}/></div>)}
    </section></div>;
}

export function InvoiceReview() {
  const { id } = useParams();
  const navigate = useNavigate();
  const record = useResource<Intake>('/invoice-intake/'+id);
  const [supplierText, setSupplierText] = useState('');
  const [supplierQuery, setSupplierQuery] = useState('');
  const [supplierPage, setSupplierPage] = useState(1);
  const [supplierOptions, setSupplierOptions] = useState<Company[]>([]);
  const [projectText, setProjectText] = useState('');
  const [dialog, setDialog] = useState<'supplier' | 'project' | null>(null);
  const [openSelect, setOpenSelect] = useState<'supplier' | 'project' | null>(null);
  const [dialogError, setDialogError] = useState('');
  const [newProjectReference, setNewProjectReference] = useState('');
  const referenceCheck=useDuplicateCheck(dialog==='project'&&newProjectReference.trim()&&newProjectReference.trim().length<=200?'/projects/check-reference?'+new URLSearchParams({reference:newProjectReference.trim()}):null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const type = scanType(record.data?.kind,record.data?.direction);
  const party = type.party;
  const detectedSupplier = record.data?.result?.supplier;
  const detectedLabel = [detectedSupplier?.name, detectedSupplier?.registration_number].filter(Boolean).join(' ');
  const companies = useResource<Page<Company>>('/companies?'+new URLSearchParams({category:party,size:'100',page:String(supplierPage),search:supplierQuery}));
  const detectedMatches = useResource<Page<Company>>(detectedSupplier?.name ? '/companies?'+new URLSearchParams({category:party,size:'100',search:detectedSupplier.name}) : null);
  useEffect(() => {
    if (!companies.data) return;
    setSupplierOptions(previous => supplierPage === 1 ? companies.data!.items : [...previous, ...companies.data!.items.filter(company => !previous.some(item => item.id === company.id))]);
  }, [companies.data, supplierPage]);
  const projects = useResource<Page<Project>>('/projects?'+new URLSearchParams({size:'100',search:projectText}));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewOffset, setPreviewOffset] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  function movePreview(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    setPreviewOffset({ x: drag.current.left + event.clientX - drag.current.x, y: drag.current.top + event.clientY - drag.current.y });
  }
  const [companyId, setCompanyId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [number, setNumber] = useState('');
  const [date, setDate] = useState('');
  const numberCheck=useDuplicateCheck(number.trim()&&number.trim().length<=200&&companyId?'/documents/check-number?'+new URLSearchParams({number:number.trim(),companyId,kind:type.kind,direction:type.direction}):null);
  const [tax, setTax] = useState('0');
  const [discount, setDiscount] = useState('0');
  const [subtotal, setSubtotal] = useState('');
  const [total, setTotal] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  useEffect(() => {
    if (!record.data) return;
    const result = record.data.result;
    setProjectId(record.data.projectId ?? ''); setNumber(result?.invoice_number ?? ''); setDate(result?.invoice_date ?? '');
    setTax(String(result?.tax ?? '0')); setLines(result?.items ?? []);
    setSupplierText([result?.supplier?.name, result?.supplier?.registration_number].filter(Boolean).join(' '));
    setSubtotal(String(result?.subtotal ?? '')); setTotal(String(result?.total ?? ''));
    if (record.data.projectId) api.get<Project>('/projects/'+record.data.projectId).then(response => setProjectText(response.data.reference+' · '+response.data.name)).catch(() => {});
  }, [record.data?.id, record.data?.version]);
  useEffect(() => {
    if (companyId || supplierText !== detectedLabel || !record.data?.result?.supplier?.name || !detectedMatches.data) return;
    const name = record.data.result.supplier.name.trim().toLowerCase();
    const matches = detectedMatches.data.items.filter(company => company.name.trim().toLowerCase() === name);
    if (matches.length === 1) setCompanyId(matches[0].id);
  }, [detectedMatches.data, companyId, record.data?.id, supplierText, detectedLabel]);
  async function retry() { setBusy(true); setError(''); try { await api.post('/invoice-intake/'+id+'/retry', {}); record.reload(); } catch (err) { setError(message(err)); } finally { setBusy(false); } }
  async function convert(event: FormEvent) {
    event.preventDefault(); if (!record.data || numberCheck.exists || numberCheck.checking) return; setBusy(true); setError('');
    try {
      if (!companyId || !projectId) throw new Error('Select an existing counterparty and project, or create them.');
      const response = await api.post('/invoice-intake/'+id+'/convert', { version: record.data.version, document: {
        kind:type.kind, direction:type.direction, number, date, projectId, companyId, tax, discount,
        lines: lines.map(line => ({description:line.description, quantity:String(line.quantity ?? ''), unitPrice:String(line.unit_price ?? '')})),
      }, reviewedAmounts:{lines:lines.map(line=>String(line.amount ?? '')),subtotal,total}});
      navigate('/documents/'+response.data.id);
    } catch (err) { setError(err instanceof Error && !('isAxiosError' in err) ? err.message : message(err)); } finally { setBusy(false); }
  }
  if (record.loading) return <Loader/>;
  if (!record.data) return <Failure text={record.error || 'Invoice not found.'}/>;
  const row = record.data, extracted = row.result;
  return <div className="page"><PageHeader title={row.name} description="Review extracted information before creating a draft." crumb={<Link to={scanUrl(type.kind,type.direction)}>{type.label} inbox</Link>}/>
    {error && <Failure text={error}/>}<div className="detail-grid invoice-review-grid"><div className="stack"><section className="panel padded invoice-preview"><div className="card-heading"><h2>Original {type.singular}</h2><Badge status={row.status}/></div>
      <div className="invoice-preview-actions">{row.mediaType.startsWith('image/') && <>
        <button type="button" className="button secondary" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(current => Math.max(1, current - 0.25))}><Minus size={16}/></button>
        <span aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" className="button secondary" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom(current => Math.min(4, current + 0.25))}><Plus size={16}/></button>
        <button type="button" className="button secondary" onClick={() => { setZoom(1); setPreviewOffset({ x: 0, y: 0 }); }}>Reset</button>
      </>}<a className="row-link" href={'/api/v1/invoice-intake/'+id+'/file'} target="_blank" rel="noreferrer">Open original</a></div>
      {row.mediaType.startsWith('image/') ? <div className="invoice-image-viewport" tabIndex={0} role="region" aria-label="Invoice image. Drag to move, or use arrow keys." onPointerDown={event => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, left: previewOffset.x, top: previewOffset.y }; }} onPointerMove={movePreview} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onKeyDown={event => { const moves: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }; const delta = moves[event.key]; if (delta) { event.preventDefault(); setPreviewOffset(current => ({ x: current.x + delta[0], y: current.y + delta[1] })); } }}>
        <img alt="Original invoice" draggable={false} src={'/api/v1/invoice-intake/'+id+'/file'} className="invoice-preview-image" style={{ transform: `translate(${previewOffset.x}px, ${previewOffset.y}px) scale(${zoom})` }}/>
      </div> : <iframe title="Original invoice" src={'/api/v1/invoice-intake/'+id+'/file'} className="invoice-preview-frame"/>}
    </section></div><div className="stack"><section className="panel padded">
      {row.documentId ? <Link className="button primary" to={'/documents/'+row.documentId}>Open document draft</Link> : row.status === 'FAILED' ? <><Failure text={row.error || 'Extraction failed.'}/><button className="button secondary" disabled={busy} onClick={retry}>Retry extraction</button></> : row.status !== 'REVIEW' ? <p>Extraction is {row.status.toLowerCase()}. <button className="button secondary" onClick={record.reload}>Refresh</button></p> : <form className="form-grid" onSubmit={convert}>
        <h2 className="wide">{type.singular} details</h2>
        {extracted?.arithmetic_valid === false && <Failure text="The extracted totals do not reconcile. Check the original."/>}
        {extracted?.arithmetic_corrections?.map(value => <p className="muted wide" key={value}>{value}</p>)}
        <div className="invoice-select" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpenSelect(null);}}><Field name={party}><input required role="combobox" aria-expanded={openSelect==='supplier'} aria-controls="supplier-options" value={supplierText} placeholder={"Search or create "+party.toLowerCase()} onFocus={()=>setOpenSelect('supplier')} onChange={e=>{setSupplierText(e.target.value);setSupplierQuery(e.target.value);setSupplierPage(1);setSupplierOptions([]);setCompanyId('');setOpenSelect('supplier');}} onKeyDown={e=>{if(e.key==='Escape')setOpenSelect(null);}}/></Field>
          {openSelect==='supplier'&&<div className="invoice-select-options" id="supplier-options" role="listbox"><button type="button" role="option" aria-selected={false} onClick={()=>{setOpenSelect(null);setDialogError('');setDialog('supplier');}}>＋ Create new {party.toLowerCase()}</button>{supplierOptions.map(company=><button type="button" role="option" aria-selected={companyId===company.id} key={company.id} onClick={()=>{setCompanyId(company.id);setSupplierText(company.name);setSupplierQuery('');setSupplierPage(1);setOpenSelect(null);}}>{company.name}</button>)}{companies.data && supplierOptions.length < companies.data.total && <button type="button" onClick={()=>setSupplierPage(page=>page+1)}>Load more suppliers</button>}{companies.loading&&<span className="muted">Loading suppliers…</span>}{companies.error&&<button type="button" onClick={companies.reload}>Unable to load suppliers. Retry</button>}</div>}
          {!companyId&&supplierText&&<small>Select a matching counterparty or create one.</small>}</div>
        <div className="invoice-select" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpenSelect(null);}}><Field name="Project"><input required role="combobox" aria-expanded={openSelect==='project'} aria-controls="project-options" value={projectText} placeholder="Search or create project" onFocus={()=>setOpenSelect('project')} onChange={e=>{setProjectText(e.target.value);setProjectId('');setOpenSelect('project');}} onKeyDown={e=>{if(e.key==='Escape')setOpenSelect(null);}}/></Field>
          {openSelect==='project'&&<div className="invoice-select-options" id="project-options" role="listbox"><button type="button" role="option" aria-selected={false} onClick={()=>{setOpenSelect(null);setDialogError('');setNewProjectReference('');setDialog('project');}}>＋ Create new project</button>{projects.data?.items.map(project=><button type="button" role="option" aria-selected={projectId===project.id} key={project.id} onClick={()=>{setProjectId(project.id);setProjectText(project.reference+' · '+project.name);setOpenSelect(null);}}>{project.reference} · {project.name}</button>)}</div>}
          {!projectId&&projectText&&<small>Select a matching project or create one.</small>}</div>
        <Field name="Document number"><input required maxLength={200} value={number} onChange={e=>setNumber(e.target.value)} aria-invalid={numberCheck.exists} aria-describedby={numberCheck.exists?'scan-number-error':undefined}/>{numberCheck.exists&&<span className="field-error" id="scan-number-error" role="alert">This document number already exists for this counterparty.</span>}{numberCheck.error&&<span className="field-error">Unable to check the number. It will be checked when you save.</span>}</Field><Field name="Document date"><input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field>
        {lines.map((line,index)=><div className="wide form-grid invoice-review-line" key={index}><Field name={'Description '+(index+1)} wide><input required value={line.description || ''} onChange={e=>setLines(old=>old.map((x,i)=>i===index?{...x,description:e.target.value}:x))}/></Field>
          <Field name="Quantity"><input required value={line.quantity ?? ''} onChange={e=>setLines(old=>old.map((x,i)=>i===index?{...x,quantity:e.target.value}:x))}/></Field>
          <Field name="Unit price"><input required value={line.unit_price ?? ''} onChange={e=>setLines(old=>old.map((x,i)=>i===index?{...x,unit_price:e.target.value}:x))}/></Field>
          <Field name="Line amount"><input required inputMode="decimal" value={line.amount ?? ''} onChange={e=>setLines(old=>old.map((x,i)=>i===index?{...x,amount:e.target.value}:x))}/></Field><div className="invoice-line-actions"><button type="button" className="button secondary" aria-label={'Remove line '+(index+1)} onClick={()=>setLines(old=>old.filter((_,i)=>i!==index))}>Remove line</button></div></div>)}
        <div className="wide invoice-add-line"><button type="button" className="button secondary" onClick={()=>setLines(old=>[...old,{description:'',quantity:'1',unit_price:'',amount:null}])}>Add line</button></div>
        <div className="wide invoice-totals form-grid"><Field name="Tax"><input required value={tax} onChange={e=>setTax(e.target.value)}/></Field><Field name="Discount"><input required value={discount} onChange={e=>setDiscount(e.target.value)}/></Field>
        <Field name="Subtotal"><input required inputMode="decimal" value={subtotal} onChange={e=>setSubtotal(e.target.value)}/></Field><Field name="Total"><input required inputMode="decimal" value={total} onChange={e=>setTotal(e.target.value)}/></Field>
        </div><div className="wide invoice-submit"><button className="button primary" disabled={busy || !lines.length || numberCheck.exists || numberCheck.checking}>Create document draft</button></div>
      </form>}
    </section></div></div>
    {dialog&&<Dialog title={dialog==='supplier'?'New '+party.toLowerCase():'New project'} close={()=>{if(!dialogBusy)setDialog(null);}}><form className="form-grid" onSubmit={async event=>{
      event.preventDefault(); if(dialog==='project'&&(referenceCheck.exists||referenceCheck.checking))return; setDialogBusy(true); setDialogError('');
      const values=Object.fromEntries(new FormData(event.currentTarget));
      try {
        if(dialog==='supplier') {const response=await api.post<Company>('/companies',{...values,category:party});setCompanyId(response.data.id);setSupplierText(response.data.name);setSupplierQuery('');setSupplierPage(1);companies.reload();}
        else {const response=await api.post<Project>('/projects',{...values,status:'Pending'});setProjectId(response.data.id);setProjectText(response.data.reference+' · '+response.data.name);}
        setDialog(null);
      } catch(err) {setDialogError(message(err));} finally {setDialogBusy(false);}
    }}>
      {dialog==='supplier'?<><Field name={party+" name"} wide><input name="name" required maxLength={200} defaultValue={extracted?.supplier?.name??supplierText}/></Field><Field name="Email"><input name="email" type="email"/></Field><Field name="Phone"><input name="phone"/></Field><Field name="Address" wide><textarea name="address"/></Field><Field name="Notes" wide><textarea name="notes" defaultValue={extracted?.supplier?.registration_number?'Registration: '+extracted.supplier.registration_number:''}/></Field></>:<><Field name="Project reference"><input name="reference" required maxLength={200} value={newProjectReference} onChange={e=>setNewProjectReference(e.target.value)} aria-invalid={referenceCheck.exists}/>{referenceCheck.exists&&<span className="field-error" role="alert">This project reference already exists.</span>}{referenceCheck.error&&<span className="field-error">Unable to check the reference. It will be checked when you save.</span>}</Field><Field name="Project name"><input name="name" required maxLength={200}/></Field><Field name="Site address" wide><textarea name="address"/></Field><Field name="Description" wide><textarea name="description"/></Field></>}
      {dialogError&&<Failure text={dialogError}/>}<button className="button primary" disabled={dialogBusy||(dialog==='project'&&(referenceCheck.exists||referenceCheck.checking))}>{dialogBusy?'Saving…':'Save'}</button>
    </form></Dialog>}
  </div>;
}
