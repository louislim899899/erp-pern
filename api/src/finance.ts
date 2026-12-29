import { BadRequestException, Body, ConflictException, Controller, Get, Inject, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Direction, Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { type Actor, Current, Roles } from './auth';
import { Database } from './db';
import { atDay, day, id, input, label, money } from './input';
import { documentScope } from './policy';
import { openingSettlement } from './settlement';

const finance = [Role.ADMIN,Role.MANAGER] as const;
const zero = new Prisma.Decimal(0);
const journalInput=z.object({
  reference:label,date:day,memo:label,sourceId:id.nullish(),lines:z.array(z.object({accountId:id,debit:money,credit:money}).strict()).min(2).max(200),
}).strict();

export function requireBalanced(lines:{debit:Prisma.Decimal|string;credit:Prisma.Decimal|string}[]) {
  let debit=zero,credit=zero;
  for(const line of lines){
    const d=new Prisma.Decimal(line.debit),c=new Prisma.Decimal(line.credit);
    if(d.lt(0)||c.lt(0)||d.isZero()===c.isZero())throw new BadRequestException('Each journal line must have a debit or a credit.');
    debit=debit.plus(d);
    credit=credit.plus(c);
  }
  if(!debit.eq(credit)||debit.isZero())throw new BadRequestException('Debits and credits must balance.');
  return debit;
}

@Controller('finance')
@Roles(...finance)
class FinanceController {
  constructor(@Inject(Database) private db: Database) {}

  @Get('accounts')
  accounts(){return this.db.account.findMany({ orderBy:{code:'asc'} });}

  @Post('accounts')
  createAccount(@Body() raw:unknown) {
    const data=input(z.object({code:z.string().trim().regex(/^[0-9A-Z.-]{2,24}$/),name:label,type:z.enum(['ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE'])}).strict(),raw);
    return this.db.account.create({data});
  }

  @Get('journals')
  journals(){return this.db.journal.findMany({orderBy:[{date:'desc'},{id:'asc'}],take:200,include:{source:{select:{id:true,number:true}},lines:{include:{account:true}}}});}

  @Post('journals')
  async create(@Current() actor:Actor,@Body() body:unknown){
    const data=input(journalInput,body);
    requireBalanced(data.lines);
    return this.db.serial(async tx=>{
      const ids=[...new Set(data.lines.map(l=>l.accountId))];
      if(await tx.account.count({where:{id:{in:ids},active:true}})!==ids.length)throw new BadRequestException('Use active accounts.');
      if(data.sourceId && !await tx.document.findFirst({where:{id:data.sourceId,archived:false,status:{in:['APPROVED','RECORDED']}}})) {
        throw new BadRequestException('Choose an approved or recorded source document.');
      }
      const row=await tx.journal.create({data:{reference:data.reference,date:atDay(data.date)!,memo:data.memo,sourceId:data.sourceId,lines:{create:data.lines}}});
      await tx.auditEvent.create({data:{entity:'journal',entityId:row.id,actor:actor.name,action:'draft created',label:row.reference}});
      return row;
    });
  }

  @Post('journals/:id/post')
  post(@Current() actor:Actor,@Param('id') key:string){
    return this.db.serial(async tx=>{
      const row=await tx.journal.findUnique({where:{id:input(id,key)},include:{lines:true,source:true}});
      if(!row)throw new NotFoundException('Journal entry not found.');
      if(row.status!=='Draft')throw new ConflictException('This journal entry is already posted.');
      if(row.source&&(row.source.archived||!['APPROVED','RECORDED'].includes(row.source.status)))throw new ConflictException('The source document is no longer approved or recorded.');
      requireBalanced(row.lines);
      const updated=await tx.journal.update({where:{id:row.id},data:{status:'Posted',postedAt:new Date()}});
      await tx.auditEvent.create({data:{entity:'journal',entityId:row.id,actor:actor.name,action:'posted',label:row.reference}});
      return updated;
    });
  }

  @Get('ledger')
  ledger(@Query() raw:unknown){
    const q=input(z.object({from:day.optional(),to:day.optional(),accountId:id.optional()}),raw);
    return this.db.journalLine.findMany({
      where:{accountId:q.accountId,journal:{status:'Posted', date:{gte:atDay(q.from)??undefined,lte:atDay(q.to)??undefined}}},
      orderBy:[{journal:{date:'desc'}},{id:'asc'}],take:500,include:{journal:true,account:true},
    });
  }

  @Get('trial')
  async trial(@Query() raw:unknown){
    const q=input(z.object({from:day.optional(),to:day.optional()}),raw);
    const [accounts, groups]=await this.db.$transaction([
      this.db.account.findMany({orderBy:{code:'asc'}}),
      this.db.journalLine.groupBy({by:['accountId'],orderBy:{accountId:'asc'},where:{journal:{status:'Posted',date:{gte:atDay(q.from)??undefined,lte:atDay(q.to)??undefined}}},_sum:{debit:true,credit:true}}),
    ]);
    const totals=new Map(groups.map(g=>[g.accountId,g._sum]));
    return accounts.map(account=>{
      const debit=totals.get(account.id)?.debit??zero;
      const credit=totals.get(account.id)?.credit??zero;
      const net=debit.minus(credit);
      return {...account,debit,credit,net};
    });
  }

  @Get('balances')
  async balances(@Current() actor:Actor,@Query() raw:unknown){
    const { direction }=input(z.object({direction:z.nativeEnum(Direction)}),raw);
    const items=await this.db.document.findMany({
      where:{...documentScope(actor),kind:'INVOICE',direction,status:{in:['APPROVED','RECORDED']},archived:false},
      select:{id:true,number:true,company:{select:{name:true}},date:true,dueDate:true,total:true,legacyKey:true,legacyStatus:true,successors:{
        where:{kind:'PAYMENT',status:{in:['APPROVED','RECORDED']},archived:false},select:{total:true},
      }},orderBy:[{date:'desc'},{id:'asc'}],
    });
    return items.map(({successors,...row})=>{
      const settled=successors.reduce((sum,p)=>sum.plus(p.total??0),openingSettlement(row));
      return {...row,settled,balance:row.total?.minus(settled)??null};
    });
  }
}
@Module({controllers:[FinanceController]})
export class FinanceModule {}
