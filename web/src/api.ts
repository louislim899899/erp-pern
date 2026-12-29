import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';

export const api = axios.create({ baseURL:'/api/v1', headers:{'X-Powerlight-Request':'1'} });
export function message(error:unknown) {
  if (axios.isAxiosError(error)) {
    const value=error.response?.data?.message;
    if(Array.isArray(value))return value.join(' · ');
    if(typeof value==='string')return value;
    if(!error.response)return 'The API could not be reached. Check your connection and try again.';
  }
  return 'The request could not be completed.';
}
export async function download(url:string,name:string) {
  const response=await api.get<Blob>(url,{responseType:'blob'});
  const target=URL.createObjectURL(response.data);
  const anchor=document.createElement('a');
  anchor.href=target;anchor.download=name;anchor.click();
  setTimeout(()=>URL.revokeObjectURL(target),1000);
}
export function useResource<T>(url:string|null, keepDataOnReload=false) {
  const [state,setState]=useState<{key:string|null;data?:T;error?:string;loading:boolean}>({key:null,loading:!!url});
  const [version,refresh]=useState(0);
  const reload=useCallback(()=>refresh(n=>n+1),[]);
  useEffect(()=>{
    if(!url)return;
    const controller=new AbortController();
    setState(previous=>keepDataOnReload&&previous.key===url ? {...previous,error:undefined,loading:true} : {key:url,loading:true});
    api.get<T>(url,{signal:controller.signal}).then(({data})=>{
      if(!controller.signal.aborted)setState({key:url,data,loading:false});
    }).catch(error=>{
      if(!controller.signal.aborted)setState(previous=>keepDataOnReload&&previous.key===url ? {...previous,error:message(error),loading:false} : {key:url,error:message(error),loading:false});
    });
    return ()=>controller.abort();
  },[url,version,keepDataOnReload]);
  return {...(url&&state.key===url?state:{key:url,loading:!!url}),reload};
}
export type Role='ADMIN'|'MANAGER'|'CLERK'|'VIEWER';
export type User={id:string;name:string;email:string;role:Role;active?:boolean};
export type Page<T>={items:T[];total:number};
export type ProjectRef={id:string;name:string;reference:string};
export type Company={id:string;name:string;category:string;email?:string|null;phone?:string|null;address?:string|null;notes?:string|null;archived:boolean};
export type Attachment={id:string;name:string;category?:string|null;available?:boolean;storageKey?:string|null};
export type Job={
  id:string;name:string;reference?:string;boq?:string;progress:string;status:string;unit?:string;
  quantity?:string;cost?:string;parentId?:string;documentLinks?:{groupNo:number;document:{id:string;number:string;kind:string;direction:string}}[];
};
export type Project=ProjectRef&{
  status:string;value:string|null; company?:Company;companyId?:string|null;startDate?:string|null;endDate?:string|null;
  description?:string|null;address?:string|null;archived:boolean;_count?:{jobs:number;documents:number};
  jobs?:Job[];costs?:{id:string;name:string;amount:string|null}[];
  attachments?:Attachment[];memberships?:{user:User}[];invoiced?:string;supplierBills?:string;
};
export type Kind='QUOTATION'|'SALES_ORDER'|'DELIVERY_ORDER'|'REQUISITION'|'PURCHASE_ORDER'|'GOODS_RECEIPT'|'INVOICE'|'PAYMENT'|'EXPENSE';
export type Direction='INCOMING'|'OUTGOING';
export type Status='DRAFT'|'PENDING_APPROVAL'|'RECORDED'|'APPROVED'|'VOID';
export type Line={id?:string;description:string;unit?:string|null;boq?:string|null;quantity:string|null;unitPrice:string|null;amount?:string|null};
export type DocumentRow={
  id:string;number:string;kind:Kind;direction:Direction;status:Status;
  date:string|null;dueDate?:string|null;currency:string;total:string|null;subtotal?:string|null;
  tax?:string;discount?:string;shipping?:string;deposit?:string;version:number;legacyKey?:string|null;
  legacyStatus?:string|null;legacyTotal?:string|null;company?:Company|null;companyId?:string|null;
  project?:ProjectRef|null;projectId?:string|null;archived:boolean;
  source?:{id:string;number:string;kind:Kind}|null;sourceId?:string|null;sourceReference?:string|null;
  deliveryNumber?:string|null;deliveryDate?:string|null;terms?:string|null;notes?:string|null;
  lines?:Line[];successors?:{id:string;number:string;kind:Kind;status:Status}[];
  approvals?:{id:string;decision:string;actor?:string|null;note?:string|null;occurredAt?:string|null}[];
  attachments?:Attachment[];
  jobs?:{jobId:string;groupNo:number;job:{id:string;name:string;boq?:string|null}}[];
  paid?:string|null;legacyPaid?:string|null;
};
export const kinds:Record<Kind,string>={
  QUOTATION:'Quotation', SALES_ORDER:'Sales order', DELIVERY_ORDER:'Delivery order',
  REQUISITION:'Purchase requisition', PURCHASE_ORDER:'Purchase order', GOODS_RECEIPT:'Goods received note',
  INVOICE:'Invoice', PAYMENT:'Payment', EXPENSE:'Expense',
};
export const dateLabel=(value?:string|null)=>value ? new Intl.DateTimeFormat('en-MY',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(value)) : '—';
export const dateField=(value?:string|null)=>value?.slice(0,10)||'';
export const currentDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur'}).format(new Date());
export function moneyLabel(value?:string|number|null) {
  if(value==null)return '—';
  if(typeof value==='string'&&/^-?\d+(?:\.\d{1,2})?$/.test(value)){
    const [integer,fraction='']=value.replace(/^-/, '').split('.');
    return (value.startsWith('-')?'−':'')+'RM '+new Intl.NumberFormat('en-MY').format(BigInt(integer))+'.'+fraction.padEnd(2,'0');
  }
  return new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR',currencyDisplay:'narrowSymbol',minimumFractionDigits:2}).format(Number(value));
}
export const compactMoney=(value:string|number)=> {
  const n=Number(value);
  return Math.abs(n)>=1000 ? 'RM '+new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n) : moneyLabel(n);
};
export const statusLabel=(value:string)=>value.includes('_')||value.toUpperCase()===value
  ? value.toLowerCase().replaceAll('_',' ').replace(/^./,s=>s.toUpperCase()) : value;

export function useDuplicateCheck(url:string|null) {
  const [state,setState]=useState<{key:string|null;exists:boolean;error:boolean}>({key:null,exists:false,error:false});
  useEffect(()=>{
    if(!url)return;
    const controller=new AbortController();
    const timer=window.setTimeout(()=>{
      api.get<{exists:boolean}>(url,{signal:controller.signal}).then(response=>{
        if(!controller.signal.aborted)setState({key:url,exists:response.data.exists,error:false});
      }).catch(()=>{if(!controller.signal.aborted)setState({key:url,exists:false,error:true});});
    },350);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[url]);
  return {checking:!!url&&state.key!==url,exists:!!url&&state.key===url&&state.exists,error:!!url&&state.key===url&&state.error};
}
