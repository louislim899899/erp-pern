import { BadRequestException, Body, ConflictException, Controller, Get, Inject, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { type Actor, Current, Roles } from './auth';
import { Database } from './db';
import { atDay, day, id, input, label, money, notes } from './input';

const employee=z.object({
  code:label,name:label,email:z.union([z.string().email(),z.literal('')]).nullish(),title:label.nullish(),
  departmentId:id,active:z.boolean().optional(),
}).strict();
const month=z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);

@Controller('workforce')
@Roles(Role.ADMIN)
class WorkforceController {
  constructor(@Inject(Database) private db:Database){}
  @Get('departments')
  departments(){return this.db.department.findMany({orderBy:{name:'asc'},include:{_count:{select:{employees:true}}}});}
  @Post('departments')
  department(@Body() raw:unknown){return this.db.department.create({data:input(z.object({name:label}).strict(),raw)});}

  @Get('employees')
  employees(){return this.db.employee.findMany({orderBy:{name:'asc'},include:{department:true}});}
  @Post('employees')
  createEmployee(@Body() raw:unknown){return this.db.employee.create({data:input(employee,raw)});}
  @Patch('employees/:id')
  editEmployee(@Param('id') key:string,@Body() raw:unknown){return this.db.employee.update({where:{id:input(id,key)},data:input(employee,raw)});}

  @Get('attendance')
  attendance(){return this.db.attendance.findMany({orderBy:[{date:'desc'},{id:'asc'}],take:500,include:{employee:true}});}
  @Post('attendance')
  async markAttendance(@Body() raw:unknown){
    const data=input(z.object({
      employeeId:id,date:day,status:z.enum(['Present','Absent','On leave','Off site']),
      hours:money.refine(v=>Number(v)<=24).nullish(),note:notes,
    }).strict(),raw);
    const date=atDay(data.date)!;
    return this.db.attendance.upsert({
      where:{employeeId_date:{employeeId:data.employeeId,date}},
      create:{...data,date},update:{status:data.status,hours:data.hours,note:data.note},
    });
  }

  @Get('leave')
  leave(){return this.db.leaveRequest.findMany({orderBy:[{startDate:'desc'},{id:'asc'}],take:300,include:{employee:true}});}
  @Post('leave')
  requestLeave(@Body() raw:unknown){
    const data=input(z.object({employeeId:id,startDate:day,endDate:day,category:z.enum(['Annual','Medical','Unpaid','Other']),note:notes}).strict()
      .refine(v=>v.startDate<=v.endDate,'End date must follow start date.'),raw);
    return this.db.leaveRequest.create({data:{...data,startDate:atDay(data.startDate)!,endDate:atDay(data.endDate)!}});
  }
  @Post('leave/:id/decide')
  decide(@Current() actor:Actor,@Param('id') key:string,@Body() raw:unknown){
    const {status}=input(z.object({status:z.enum(['Approved','Declined'])}).strict(),raw);
    return this.db.serial(async tx=>{
      const request=await tx.leaveRequest.findUnique({where:{id:input(id,key)}});
      if(!request)throw new NotFoundException('Leave request not found.');
      if(request.status!=='Pending')throw new ConflictException('This request has already been reviewed.');
      if(status==='Approved'&&await tx.leaveRequest.count({where:{
        employeeId:request.employeeId,status:'Approved',startDate:{lte:request.endDate},endDate:{gte:request.startDate},
      }}))throw new ConflictException('The employee already has approved leave in this period.');
      const row=await tx.leaveRequest.update({where:{id:request.id},data:{status,decidedAt:new Date()}});
      await tx.auditEvent.create({data:{entity:'leave',entityId:row.id,label:row.category,actor:actor.name,action:status.toLowerCase()}});
      return row;
    });
  }

  @Get('payroll')
  payroll(){return this.db.payRecord.findMany({orderBy:[{period:'desc'},{employee:{name:'asc'}}],take:300,include:{employee:true}});}
  @Post('payroll')
  pay(@Body() raw:unknown){
    const data=input(z.object({employeeId:id,period:month,gross:money,deductions:money,note:notes}).strict(),raw);
    const net=new Prisma.Decimal(data.gross).minus(data.deductions);
    if(net.lt(0))throw new BadRequestException('Deductions cannot exceed the supplied gross pay.');
    return this.db.payRecord.create({data:{...data,period:atDay(data.period+'-01')!,net}});
  }
  @Post('payroll/:id/finalize')
  finalize(@Current() actor:Actor,@Param('id') key:string){
    const recordId=input(id,key);
    return this.db.serial(async tx=>{
      const result=await tx.payRecord.updateMany({where:{id:recordId,status:'Draft'},data:{status:'Finalized',finalizedAt:new Date()}});
      if(!result.count)throw new ConflictException('Only a draft payroll record can be finalized.');
      await tx.auditEvent.create({data:{entity:'payroll',entityId:recordId,label:'Payroll record',actor:actor.name,action:'finalized'}});
      return {id:recordId,status:'Finalized'};
    });
  }
}

@Module({controllers:[WorkforceController]})
export class WorkforceModule {}
