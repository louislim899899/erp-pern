import assert from 'node:assert/strict';

export async function verifyWorkforce(request, nonce) {
  const post = (path,body,expected=201) => request('/workforce/'+path,{method:'POST',body,expected});
  const department = await post('departments',{name:'Verification department '+nonce});
  const profile = {name:'Fixture Employee',code:'T'+nonce,departmentId:department.id};
  const employee = await post('employees',profile);
  await post('employees',profile,409);
  await request('/workforce/employees/'+employee.id,{method:'PATCH',body:{...profile,title:'Site supervisor'}});
  const employees = await request('/workforce/employees');
  assert.equal(employees.find(row=>row.id===employee.id).title,'Site supervisor');
  assert.equal(employees.find(row=>row.id===employee.id).department.name,department.name);

  const attendance = {employeeId:employee.id,date:'2026-12-17',status:'Present',hours:'7.50'};
  const mark = await post('attendance',attendance);
  assert.equal((await post('attendance',{...attendance,hours:'8.25'})).id,mark.id);
  await post('attendance',{...attendance,hours:'25'},400);
  const marks = (await request('/workforce/attendance')).filter(row=>row.employeeId===employee.id);
  assert.deepEqual(marks.map(row=>row.hours),['8.25']);

  const dates = {employeeId:employee.id,startDate:'2026-12-18',endDate:'2026-12-19',category:'Annual'};
  await post('leave',{...dates,endDate:'2026-12-17'},400);
  const leave = await post('leave',dates);
  assert.equal(leave.status,'Pending');
  assert.equal((await post('leave/'+leave.id+'/decide',{status:'Approved'})).status,'Approved');
  await post('leave/'+leave.id+'/decide',{status:'Declined'},409);
  const overlap = await post('leave',{...dates,startDate:'2026-12-19',endDate:'2026-12-21'});
  await post('leave/'+overlap.id+'/decide',{status:'Approved'},409);
  assert.equal((await post('leave/'+overlap.id+'/decide',{status:'Declined'})).status,'Declined');

  const payroll = {employeeId:employee.id,period:'2026-12',gross:'950.10',deductions:'32.02'};
  await post('payroll',{...payroll,deductions:'950.11'},400);
  const pay = await post('payroll',payroll);
  assert.equal(pay.net,'918.08');
  assert.equal(pay.status,'Draft');
  await post('payroll',payroll,409);
  assert.equal((await post('payroll/'+pay.id+'/finalize',{})).status,'Finalized');
  await post('payroll/'+pay.id+'/finalize',{},409);
  const saved = (await request('/workforce/payroll')).find(row=>row.id===pay.id);
  assert.equal(saved.net,'918.08');
  assert.equal(saved.status,'Finalized');
  assert.ok(saved.finalizedAt);
}

export async function verifyWorkforceAccess(request) {
  for(const resource of ['departments','employees','attendance','leave','payroll']) {
    await request('/workforce/'+resource,{expected:403});
    await request('/workforce/'+resource,{method:'POST',body:{},expected:403});
  }
  console.log('Passed Workforce functional tests for staff records, attendance, leave conflicts, payroll, and role access.');
}
