import { Controller, Get, Inject, Module, Query, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { type Actor, Current, Public, Roles, canManage } from './auth';
import { Database } from './db';
import { input } from './input';
import { documentScope, projectScope } from './policy';

const zero=new Prisma.Decimal(0);
const states: ('RECORDED'|'APPROVED')[]=['RECORDED','APPROVED'];
const formatter=new Intl.DateTimeFormat('en-MY',{month:'short',timeZone:'UTC'});
function startMonth(date:Date, offset=0) {return new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+offset,1));}

@Controller()
class OverviewController {
  constructor(@Inject(Database) private db:Database){}

  @Public()
  @Get('health')
  async health(){
    try {await this.db.$queryRaw`SELECT 1`;}
    catch {throw new ServiceUnavailableException('Database unavailable.');}
    return {status:'ok'};
  }

  @Get('overview')
  async overview(@Current() actor:Actor,@Query() query:unknown){
    const {range}=input(z.object({range:z.enum(['month','quarter','year','all']).default('all')}),query);
    const scope={...documentScope(actor),archived:false};
    const last=range==='all'?await this.db.document.findFirst({
      where:{...scope,kind:'INVOICE',date:{not:null},status:{in:states}},orderBy:{date:'desc'},select:{date:true},
    }):null;
    const now=last?.date??new Date();
    const months=range==='month'?1:range==='quarter'?3:12;
    const end=startMonth(now,1);
    const start=startMonth(now,1-months);
    const date=range==='all'?undefined:{gte:start,lt:end};
    const where={...scope,date};
    const [totals,chart,customers,orders,projects,queue,recent] = await this.db.$transaction([
      this.db.document.groupBy({by:['direction'],orderBy:{direction:'asc'},where:{...where,kind:'INVOICE',status:{in:states}},_sum:{total:true}}),
      this.db.document.findMany({where:{...scope,date:{gte:range==='all'?startMonth(now,-5):start,lt:end},kind:'INVOICE',status:{in:states}},select:{date:true,direction:true,total:true}}),
      this.db.document.groupBy({by:['companyId'],orderBy:{companyId:'asc'},where:{...where,kind:'INVOICE',direction:'OUTGOING',companyId:{not:null},status:{in:states}}}),
      this.db.document.count({where:{...where,kind:{in:['PURCHASE_ORDER','SALES_ORDER']},status:{not:'VOID'}}}),
      this.db.project.count({where:{...projectScope(actor),archived:false}}),
      this.db.document.count({where:{...scope,status:'PENDING_APPROVAL'}}),
      this.db.document.findMany({where,orderBy:[{date:{sort:'desc',nulls:'last'}},{id:'desc'}],take:6,include:{company:{select:{name:true}},project:{select:{name:true}}}}),
    ]);
    const count=range==='all'?6:months;
    const buckets=Array.from({length:count},(_,index)=>{
      const from=startMonth(now,index-(count-1)), to=startMonth(from,1);
      const records=chart.filter(r=>r.date && r.date>=from && r.date<to);
      const sum=(direction:string)=>records.filter(r=>r.direction===direction).reduce((s,r)=>s.plus(r.total??0),zero);
      const revenue=sum('OUTGOING'),cost=sum('INCOMING');
      return {label:formatter.format(from),revenue:revenue.toString(),cost:cost.toString(),margin:revenue.minus(cost).toString()};
    });
    return { revenue:totals.find(x=>x.direction==='OUTGOING')?._sum?.total??zero,
      cost:totals.find(x=>x.direction==='INCOMING')?._sum?.total??zero,customers:customers.length,orders,projects,queue,buckets,recent,
    };
  }

  @Get('notifications')
  notifications(@Current() actor:Actor) {
    return this.db.document.findMany({where:{...documentScope(actor),archived:false,status:'PENDING_APPROVAL'},
      select:{id:true,number:true,kind:true,updatedAt:true},orderBy:{updatedAt:'desc'},take:8});
  }

  @Roles(Role.ADMIN,Role.MANAGER)
  @Get('audit')
  audit(@Current() actor:Actor){
    if(!canManage(actor))return [];
    return this.db.auditEvent.findMany({orderBy:{occurredAt:'desc'},take:100});
  }

  @Roles(Role.ADMIN,Role.MANAGER)
  @Get('imports')
  imports(){return this.db.importRun.findMany({orderBy:{createdAt:'desc'},take:30});}
}
@Module({controllers:[OverviewController]})
export class OverviewModule {}
