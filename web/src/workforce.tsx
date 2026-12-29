import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { api,currentDate,dateLabel,message,moneyLabel,useResource } from './api';
import { Badge,Dialog,Failure,Field,Loader,PageHeader,Table } from './ui';

type Mode='departments'|'employees'|'attendance'|'leave'|'payroll';
type Department={id:string;name:string;_count?:{employees:number}};
type Employee={id:string;name:string;code:string;email?:string;title?:string;active:boolean;department:Department};
type Attendance={id:string;employee:Employee;date:string;hours?:string;status:string};
type Leave={id:string;employee:Employee;startDate:string;endDate:string;category:string;status:string};
type Payroll={id:string;employee:Employee;period:string;gross:string;deductions:string;net:string;status:string};
const titles:Record<Mode,string>={departments:'Departments',employees:'Employees',attendance:'Attendance',leave:'Leave requests',payroll:'Payroll register'};
const actions:Record<Mode,string>={departments:'Add department',employees:'Add employee',attendance:'Record attendance',leave:'Record leave request',payroll:'Add payroll record'};

export function Workforce({mode}:{mode:Mode}){
  const [open,setOpen]=useState(false);
  const [selected,setSelected]=useState<Employee|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [departmentId,setDepartmentId]=useState('');
  const [newDepartment,setNewDepartment]=useState<Department|null>(null);
  const [creatingDepartment,setCreatingDepartment]=useState(false);
  const [departmentBusy,setDepartmentBusy]=useState(false);
  const [departmentError,setDepartmentError]=useState('');
  const [confirmation,setConfirmation]=useState<{path:string;title:string;body:object}|null>(null);
  const departments=useResource<Department[]>(mode==='departments'||mode==='employees'&&open?'/workforce/departments':null);
  const employees=useResource<Employee[]>(mode==='employees'||open&&mode!=='departments'?'/workforce/employees':null);
  const attendance=useResource<Attendance[]>(mode==='attendance'?'/workforce/attendance':null);
  const leave=useResource<Leave[]>(mode==='leave'?'/workforce/leave':null);
  const payroll=useResource<Payroll[]>(mode==='payroll'?'/workforce/payroll':null);
  const result={departments,employees,attendance,leave,payroll}[mode];
  const person=(employee:Employee)=><><strong>{employee.name}</strong><small>{employee.code}</small></>;
  async function write(path:string,data:object,patch=false){
    setBusy(true);setError('');
    try{patch?await api.patch(path,data):await api.post(path,data);setOpen(false);setConfirmation(null);result.reload();}
    catch(e){setError(message(e));}
    finally{setBusy(false);}
  }

  const employeeCols:ColumnDef<Employee>[]=[
    {id:'employee',header:'Employee',cell:({row})=>person(row.original)},
    {id:'department',header:'Department',cell:({row})=>row.original.department.name},
    {accessorKey:'title',header:'Position'},{accessorKey:'email',header:'Work email'},
    {id:'status',header:'Status',cell:({row})=><Badge status={row.original.active?'Active':'Inactive'}/>},
    {id:'edit',header:'',cell:({row})=><button className="button secondary" onClick={()=>{setSelected(row.original);setDepartmentId(row.original.department.id);setNewDepartment(null);setOpen(true);}}>Edit</button>},
  ];
  const leaveCols:ColumnDef<Leave>[]=[
    {id:'employee',header:'Employee',cell:({row})=>person(row.original.employee)},
    {accessorKey:'category',header:'Category'},
    {id:'dates',header:'Leave period',cell:({row})=>dateLabel(row.original.startDate)+' – '+dateLabel(row.original.endDate)},
    {accessorKey:'status',header:'Status',cell:({row})=><Badge status={row.original.status}/>},
    {id:'decision',header:'Review',cell:({row})=>row.original.status==='Pending'&&<div className="actions">
      {['Approved','Declined'].map(status=><button key={status} className="button secondary" onClick={()=>setConfirmation({
        path:'/workforce/leave/'+row.original.id+'/decide',title:(status==='Approved'?'Approve':'Decline')+' leave for '+row.original.employee.name,body:{status},
      })}>{status==='Approved'?'Approve':'Decline'}</button>)}</div>},
  ];
  const payrollCols:ColumnDef<Payroll>[]=[
    {id:'employee',header:'Employee',cell:({row})=>person(row.original.employee)},
    {accessorKey:'period',header:'Period',cell:({row})=>row.original.period.slice(0,7)},
    {accessorKey:'gross',header:'Gross',cell:({row})=>moneyLabel(row.original.gross)},
    {accessorKey:'deductions',header:'Deductions',cell:({row})=>moneyLabel(row.original.deductions)},
    {accessorKey:'net',header:'Net',cell:({row})=><strong>{moneyLabel(row.original.net)}</strong>},
    {accessorKey:'status',header:'Status',cell:({row})=><Badge status={row.original.status}/>},
    {id:'finalize',header:'',cell:({row})=>row.original.status==='Draft'&&<button className="button secondary" onClick={()=>setConfirmation({
      path:'/workforce/payroll/'+row.original.id+'/finalize',body:{},title:'Finalize payroll record for '+row.original.employee.name,
    })}>Finalize</button>},
  ];
  return <div className="page">
    <PageHeader title={titles[mode]} description={mode==='payroll'?'Register reviewed gross pay and deductions by employee and period.':'Manage internal staff and workforce records.'}
      crumb={<span>Human Resources / {titles[mode]}</span>} actions={<button className="button primary" onClick={()=>{setSelected(null);setDepartmentId('');setNewDepartment(null);setOpen(true);}}><Plus size={16}/>{actions[mode]}</button>}/>
    <section className="panel">
      {result.loading?<Loader/>:result.error?<Failure text={result.error} retry={result.reload}/>:mode==='departments'?<Table rows={departments.data??[]} columns={[
        {accessorKey:'name',header:'Department'},{id:'count',header:'Employees',cell:({row})=>row.original._count?.employees??0},
      ]}/>:mode==='employees'?<Table rows={employees.data??[]} columns={employeeCols}/>:mode==='attendance'?<Table rows={attendance.data??[]} columns={[
        {id:'employee',header:'Employee',cell:({row})=>person(row.original.employee)},{accessorKey:'date',header:'Date',cell:({row})=>dateLabel(row.original.date)},
        {accessorKey:'hours',header:'Hours',cell:({row})=>row.original.hours??'—'},{accessorKey:'status',header:'Status',cell:({row})=><Badge status={row.original.status}/>},
      ]}/>:mode==='leave'?<Table rows={leave.data??[]} columns={leaveCols}/>:<Table rows={payroll.data??[]} columns={payrollCols}/>}
    </section>
    {open&&<Dialog title={selected?'Edit employee':actions[mode]} close={()=>{setOpen(false);setError('');}}>
      <form className="form-grid" onSubmit={e=>{
        e.preventDefault();
        const data:Record<string,unknown>=Object.fromEntries(new FormData(e.currentTarget));
        if(mode==='attendance'&&!data.hours)data.hours=null;
        if(mode==='employees'){
          data.active=data.active==='true'; if(!data.title)data.title=null;
        }
        void write('/workforce/'+mode+(selected?'/'+selected.id:''),data,Boolean(selected));
      }}>
        {mode==='departments'&&<Field name="Department name" wide><input name="name" required maxLength={200}/></Field>}
        {mode==='employees'&&<>
          <Field name="Employee code"><input name="code" defaultValue={selected?.code} required/></Field>
          <Field name="Full name"><input name="name" defaultValue={selected?.name} required/></Field>
          <Field name="Department"><select name="departmentId" value={departmentId} required onChange={event=>{
            if(event.target.value==='create'){setDepartmentError('');setCreatingDepartment(true);return;}
            setDepartmentId(event.target.value);
          }}><option value="">Select department</option><option value="create">＋ Create new department</option>
            {newDepartment&&!departments.data?.some(d=>d.id===newDepartment.id)&&<option value={newDepartment.id}>{newDepartment.name}</option>}
            {departments.data?.map(d=><option value={d.id} key={d.id}>{d.name}</option>)}
          </select>{departments.error&&<small>Could not load departments. <button type="button" onClick={departments.reload}>Retry</button></small>}</Field>
          <Field name="Position"><input name="title" defaultValue={selected?.title??''}/></Field>
          <Field name="Work email"><input name="email" type="email" defaultValue={selected?.email??''}/></Field>
          <Field name="Employment status"><select name="active" defaultValue={selected?.active===false?'false':'true'}><option value="true">Active</option><option value="false">Inactive</option></select></Field>
        </>}
        {['attendance','leave','payroll'].includes(mode)&&<Field name="Employee" wide><select name="employeeId" required><option value="">Select employee</option>{employees.data?.filter(e=>e.active).map(e=><option value={e.id} key={e.id}>{e.code} · {e.name}</option>)}</select></Field>}
        {mode==='attendance'&&<>
          <Field name="Date"><input name="date" type="date" defaultValue={currentDate()} required/></Field>
          <Field name="Status"><select name="status"><option>Present</option><option>Absent</option><option>On leave</option><option>Off site</option></select></Field>
          <Field name="Hours"><input name="hours" type="number" min="0" max="24" step=".01"/></Field>
        </>}
        {mode==='leave'&&<>
          <Field name="Start date"><input name="startDate" type="date" defaultValue={currentDate()} required/></Field>
          <Field name="End date"><input name="endDate" type="date" defaultValue={currentDate()} required/></Field>
          <Field name="Category"><select name="category"><option>Annual</option><option>Medical</option><option>Unpaid</option><option>Other</option></select></Field>
        </>}
        {mode==='payroll'&&<>
          <Field name="Payroll period"><input type="month" name="period" defaultValue={currentDate().slice(0,7)} required/></Field>
          <Field name="Gross pay (MYR)"><input type="number" name="gross" min="0" step=".01" required/></Field>
          <Field name="Reviewed deductions (MYR)"><input type="number" name="deductions" min="0" step=".01" defaultValue="0" required/></Field>
        </>}
        {['attendance','leave','payroll'].includes(mode)&&<Field name="Notes" wide><textarea name="note" maxLength={10000}/></Field>}
        {error&&<Failure text={error}/>}
        <div className="actions form-actions wide"><button className="button primary" disabled={busy}>Save record</button></div>
      </form>
    </Dialog>}
    {creatingDepartment&&<Dialog title="New department" close={()=>{if(!departmentBusy){setCreatingDepartment(false);setDepartmentError('');}}}>
      <form className="form-grid" onSubmit={async event=>{
        event.preventDefault();setDepartmentBusy(true);setDepartmentError('');
        const name=String(new FormData(event.currentTarget).get('name')??'').trim();
        try{const response=await api.post<Department>('/workforce/departments',{name});setNewDepartment(response.data);setDepartmentId(response.data.id);setCreatingDepartment(false);departments.reload();}
        catch(e){setDepartmentError(message(e));}finally{setDepartmentBusy(false);}
      }}><Field name="Department name" wide><input name="name" required maxLength={200} autoFocus/></Field>
        {departmentError&&<Failure text={departmentError}/>}<div className="actions form-actions wide"><button className="button primary" disabled={departmentBusy}>{departmentBusy?'Saving…':'Save department'}</button></div>
      </form>
    </Dialog>}
    {confirmation&&<Dialog title={confirmation.title} close={()=>{setConfirmation(null);setError('');}}>
      {error&&<Failure text={error}/>}
      <div className="actions form-actions"><button className="button secondary" onClick={()=>setConfirmation(null)}>Cancel</button><button className="button primary" disabled={busy} onClick={()=>void write(confirmation.path,confirmation.body)}>Confirm</button></div>
    </Dialog>}
  </div>;
}
