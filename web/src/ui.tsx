import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { ChevronLeft, ChevronRight, CircleAlert, FileStack, LoaderCircle, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { statusLabel } from './api';

export function Badge({status}:{status:string}) {
  const key=status.toLowerCase();
  const tone=/^paid$|^approved$|^completed$|^posted$|^active$|^received$/.test(key)?'good':
    /pending|outstanding/.test(key)?'warn':/void|archiv|overdue|cancel/.test(key)?'bad':/record|progress/.test(key)?'info':'neutral';
  return <span className={'badge '+tone}><i/>{statusLabel(status)}</span>;
}
export function PageHeader({title,description,crumb,actions}:{title:string;description?:string;crumb?:ReactNode;actions?:ReactNode}){
  useEffect(()=>{document.title=title+' | Powerlight ERP';},[title]);
  return <>
    {crumb&&<div className="crumb"><Link to="/">Workspace</Link><ChevronRight size={13}/>{crumb}</div>}
    <div className="page-header"><div><h1>{title}</h1>{description&&<p>{description}</p>}</div>{actions&&<div className="actions">{actions}</div>}</div>
  </>;
}
export function Loader(){return <div className="state-card" role="status"><LoaderCircle className="spin" size={22}/><strong>Loading records</strong></div>;}
export function Empty({title='No records yet',detail,action}:{title?:string;detail?:string;action?:ReactNode}){
  return <div className="state-card"><span className="empty-icon"><FileStack size={22}/></span><strong>{title}</strong>{detail&&<p>{detail}</p>}{action}</div>;
}
export function Failure({text,retry}:{text:string;retry?:()=>void}){
  return <div className="error-note" role="alert"><CircleAlert size={17}/><span>{text}</span>{retry&&<button className="button secondary" onClick={retry}>Try again</button>}</div>;
}
export function Table<T>({rows,columns,empty}:{rows:T[];columns:ColumnDef<T>[];empty?:string}){
  const table=useReactTable({data:rows,columns,getCoreRowModel:getCoreRowModel()});
  if(!rows.length)return <Empty title={empty||'No matching records'} detail="Try changing the selected filters." />;
  return <div className="table-scroll"><table><thead>{table.getHeaderGroups().map(group=><tr key={group.id}>{group.headers.map(h=>
    <th scope="col" key={h.id}>{flexRender(h.column.columnDef.header,h.getContext())}</th>,
  )}</tr>)}</thead><tbody>{table.getRowModel().rows.map(row=><tr key={row.id}>{row.getVisibleCells().map(cell=>
    <td key={cell.id}>{flexRender(cell.column.columnDef.cell,cell.getContext())}</td>,
  )}</tr>)}</tbody></table></div>;
}
export function Pager({total,page,size,onPage}:{total:number;page:number;size:number;onPage:(page:number)=>void}){
  const last=Math.max(1,Math.ceil(total/size));
  return <div className="table-footer"><span>{total?((page-1)*size+1)+'–'+Math.min(page*size,total):0} of {total} records</span>
    <div className="actions"><button className="icon-button" aria-label="Previous page" disabled={page<=1} onClick={()=>onPage(page-1)}><ChevronLeft size={17}/></button>
      <span>Page {page} of {last}</span><button className="icon-button" aria-label="Next page" disabled={page>=last} onClick={()=>onPage(page+1)}><ChevronRight size={17}/></button></div></div>;
}
export function Dialog({title,children,close}:{title:string;children:ReactNode;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();close();}}><div className="card-heading"><h2>{title}</h2>
    <button className="icon-button" aria-label="Close dialog" onClick={close}><X size={18}/></button></div>{children}</dialog>;
}
export function Field({name,children,wide=false}:{name:string;children:ReactNode;wide?:boolean}){
  return <label className={wide?'field wide':'field'}><span>{name}</span>{children}</label>;
}
