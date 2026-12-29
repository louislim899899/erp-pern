import { Body, ConflictException, Controller, Get, Inject, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { type Actor, Current, Roles } from './auth';
import { Database } from './db';
import { atDay, contains, day, decimal, id, input, label, list, money, notes, optionalId } from './input';
import { documentScope, projectScope, requireProject } from './policy';
import { openingSettlement } from './settlement';

const manager = [Role.ADMIN, Role.MANAGER] as const;
const writers = [...manager, Role.CLERK] as const;
const companyInput = z.object({
  name: label, category: z.enum(['Customer','Supplier','Both']), email: z.union([z.string().trim().email(), z.literal('')]).nullish(),
  phone: z.string().trim().max(100).nullish(), address: notes, notes, archived: z.boolean().optional(),
}).strict();
const projectInput = z.object({
  reference: label, name: label, companyId: optionalId,
  value: money.nullish(), status: z.enum(['Pending','In progress','Completed','Cancelled']),
  startDate: day.nullish(), endDate: day.nullish(), address: notes, description: notes,
}).strict().refine(data => !data.startDate || !data.endDate || data.startDate <= data.endDate, 'End date must be on or after the start date.');
const jobInput = z.object({
  name: label, reference: z.string().trim().max(100).nullish(), boq: z.string().trim().max(100).nullish(),
  unit: z.string().trim().max(40).nullish(), quantity: decimal.nullish(), cost: money.nullish(),
  description: notes, parentId: optionalId, progress: z.number().min(0).max(100).optional(),
}).strict();
const profile = { id:true, name:true, email:true, active:true, role:true } as const;

@Controller()
class WorkspaceController {
  constructor(@Inject(Database) private db: Database) {}

  @Get('companies')
  async companies(@Query() query: unknown) {
    const q = input(list.extend({ category: z.enum(['Customer','Supplier','Both']).optional() }), query);
    const where: Prisma.CompanyWhereInput = {
      archived: q.archived === 'true',
      category: q.category ? { in: [q.category, 'Both'] } : undefined,
      OR: q.search ? [{ name: contains(q.search) }, { email: contains(q.search) }] : undefined,
    };
    const [items,total] = await this.db.$transaction([
      this.db.company.findMany({ where, orderBy: [{ name: 'asc' }, {id:'asc'}], skip: (q.page-1)*q.size, take: q.size }),
      this.db.company.count({ where }),
    ]);
    return { items,total };
  }

  @Get('companies/:id')
  async company(@Param('id') raw: string) {
    const row = await this.db.company.findUnique({ where: { id: input(id, raw) } });
    if (!row) throw new NotFoundException('Company not found.');
    return row;
  }

  @Roles(...manager)
  @Get('companies/:id/statement')
  async statement(@Param('id') raw: string, @Query() query: unknown) {
    const companyId = input(id, raw);
    const {through} = input(z.object({through:day.optional()}).strict(), query);
    const cutoff = through ? {lte:atDay(through)!} : undefined;
    const eligible = {archived:false,status:{in:['APPROVED','RECORDED']}} satisfies Prisma.DocumentWhereInput;
    const record = await this.db.$transaction(tx=>tx.company.findFirst({
      where:{id:companyId,category:{in:['Customer','Both']}},
      select:{id:true,name:true,address:true,documents:{
        where:{...eligible,kind:'INVOICE',direction:'OUTGOING',date:cutoff},
        orderBy:[{date:{sort:'desc',nulls:'last'}},{number:'asc'},{id:'asc'}],
        select:{id:true,number:true,date:true,dueDate:true,total:true,legacyKey:true,legacyStatus:true,
          project:{select:{id:true,name:true,reference:true}},successors:{
            where:{...eligible,kind:'PAYMENT',direction:'INCOMING',companyId,date:cutoff},
            orderBy:[{date:{sort:'asc',nulls:'last'}},{number:'asc'},{id:'asc'}],
            select:{id:true,number:true,date:true,total:true},
          },
        },
      }},
    }),{isolationLevel:'RepeatableRead'});
    if (!record) throw new NotFoundException('Customer not found.');

    const {documents,...customer} = record;
    const zero = new Prisma.Decimal(0);
    const summary = {invoiced:zero,settled:zero,balance:zero,unknownTotals:0};
    const rows = documents.map(({successors:payments,legacyKey,legacyStatus,...invoice})=>{
      const legacySettlement = openingSettlement({legacyKey,legacyStatus,total:invoice.total});
      const settled = payments.reduce((sum,payment)=>sum.plus(payment.total??0),legacySettlement);
      const balance = invoice.total?.minus(settled)??null;
      if (invoice.total && balance) {
        summary.invoiced = summary.invoiced.plus(invoice.total);
        summary.settled = summary.settled.plus(settled);
        summary.balance = summary.balance.plus(balance);
      } else {
        summary.unknownTotals++;
      }
      return {...invoice,legacySettlement,settled,balance,payments};
    });
    return {customer,through:through??null,summary,rows};
  }

  @Roles(...writers)
  @Post('companies')
  createCompany(@Body() body: unknown) { return this.db.company.create({ data: input(companyInput, body) }); }

  @Roles(...writers)
  @Patch('companies/:id')
  editCompany(@Param('id') raw: string, @Body() body: unknown) {
    return this.db.company.update({ where: { id: input(id, raw) }, data: input(companyInput, body) });
  }

  @Get('projects')
  async projects(@Current() actor: Actor, @Query() query: unknown) {
    const q = input(list.extend({ sort:z.enum(['updated','name','reference']).default('updated') }), query);
    const where: Prisma.ProjectWhereInput = {
      ...projectScope(actor), archived: q.archived === 'true',
      OR: q.search ? [{ name: contains(q.search) }, { reference: contains(q.search) }, { company: { name: contains(q.search) } }] : undefined,
    };
    const orderBy: Prisma.ProjectOrderByWithRelationInput = q.sort === 'name' ? { name: 'asc' } : q.sort === 'reference' ? { reference: 'asc' } : { updatedAt: 'desc' };
    const [items,total] = await this.db.$transaction([
      this.db.project.findMany({ where, orderBy:[orderBy,{id:'asc'}], include: { company: true, _count: { select: { jobs: true, documents: true } } }, skip:(q.page-1)*q.size, take:q.size }),
      this.db.project.count({ where }),
    ]);
    return { items,total };
  }

  @Roles(...writers)
  @Get('projects/check-reference')
  async checkProjectReference(@Current() actor:Actor,@Query() query:unknown) {
    const data=input(z.object({reference:label,excludeId:id.optional()}).strict(),query);
    if(data.excludeId)await requireProject(this.db,actor,data.excludeId);
    return {exists:!!await this.db.project.findFirst({where:{reference:data.reference,id:{not:data.excludeId}},select:{id:true}})};
  }

  @Get('projects/:id')
  async project(@Current() actor: Actor, @Param('id') raw: string) {
    const key = input(id, raw);
    const project = await this.db.project.findFirst({
      where: { id: key, ...projectScope(actor) },
      include: {
        company: true,
        jobs: { orderBy:[{boq:'asc'},{name:'asc'}], include:{ documentLinks:{ where:{document:documentScope(actor)}, include:{ document:{ select:{ id:true, number:true, kind:true, direction:true } } } } } },
        costs: { orderBy: { name: 'asc' } }, attachments: true,
        memberships:{ select:{ user:{ select:profile } } },
      },
    });
    if (!project) throw new NotFoundException('Project not found.');
    const groups = await this.db.document.groupBy({
      by: ['direction'], where:{projectId:key, kind:'INVOICE', archived:false, status:{in:['RECORDED','APPROVED']}}, _sum:{total:true},
    });
    return { ...project, attachments:project.attachments.map(({storageKey,...file})=>({...file,available:!!storageKey})), invoiced: groups.find(x=>x.direction==='OUTGOING')?._sum.total || '0', supplierBills: groups.find(x=>x.direction==='INCOMING')?._sum.total || '0' };
  }

  @Roles(...writers)
  @Post('projects')
  async createProject(@Current() actor: Actor, @Body() body: unknown) {
    const data = input(projectInput, body);
    return this.db.serial(async tx => {
      if (await tx.project.findFirst({ where:{ reference:data.reference } })) throw new ConflictException('Project reference already exists.');
      const record = await tx.project.create({
        data:{ ...data, startDate:atDay(data.startDate), endDate:atDay(data.endDate), memberships:{create:{userId:actor.id}} },
      });
      await tx.auditEvent.create({ data:{ entity:'project', entityId:record.id, action:'created', actor:actor.name, label:record.reference } });
      return record;
    });
  }

  @Roles(...writers)
  @Patch('projects/:id')
  async editProject(@Current() actor: Actor, @Param('id') raw: string, @Body() body: unknown) {
    const key = input(id, raw);
    const data = input(projectInput, body);
    return this.db.serial(async tx => {
      const record = await requireProject(tx, actor, key);
      if (record.reference !== data.reference && await tx.project.findFirst({ where:{ reference:data.reference } })) throw new ConflictException('Project reference already exists.');
      return tx.project.update({ where:{id:key}, data:{ ...data, startDate:atDay(data.startDate), endDate:atDay(data.endDate) } });
    });
  }

  @Roles(...manager)
  @Patch('projects/:id/members')
  async members(@Current() actor: Actor, @Param('id') raw: string, @Body() body: unknown) {
    const projectId = input(id, raw);
    const { userIds } = input(z.object({ userIds:z.array(id).max(200) }).strict(), body);
    const selection = [...new Set(userIds)];
    return this.db.serial(async tx => {
      const project = await requireProject(tx, actor, projectId);
      if (await tx.user.count({ where:{id:{in:selection},active:true} }) !== selection.length) throw new NotFoundException('An active team member was not found.');
      await tx.projectMember.deleteMany({ where:{projectId,userId:{notIn:selection}} });
      await tx.projectMember.createMany({ data:selection.map(userId=>({projectId,userId})), skipDuplicates:true });
      await tx.auditEvent.create({data:{entity:'project',entityId:projectId,action:'membership updated',actor:actor.name,label:project.reference}});
      return { userIds:selection };
    });
  }

  @Roles(...writers)
  @Post('projects/:id/jobs')
  async createJob(@Current() actor: Actor, @Param('id') raw: string, @Body() body: unknown) {
    const projectId = input(id, raw);
    const data = input(jobInput, body);
    return this.db.serial(async tx => {
      const project = await requireProject(tx, actor, projectId);
      if (project.archived) throw new ConflictException('This project is archived.');
      if (data.parentId && !(await tx.job.findFirst({ where:{id:data.parentId,projectId,archived:false} }))) throw new NotFoundException('Parent job was not found in this project.');
      const progress = data.progress ?? 0;
      return tx.job.create({ data:{ ...data, progress, status:progress===100?'Completed':'In progress', projectId } });
    });
  }

  @Roles(...writers)
  @Patch('jobs/:id')
  async progress(@Current() actor: Actor, @Param('id') raw: string, @Body() body: unknown) {
    const job = await this.db.job.findFirst({ where:{ id:input(id, raw), archived:false, project:projectScope(actor) } });
    if (!job) throw new NotFoundException('Job not found.');
    const { progress } = input(z.object({ progress:z.number().min(0).max(100) }).strict(), body);
    return this.db.job.update({ where:{id:job.id}, data:{progress,status:progress===100?'Completed':'In progress'} });
  }

  @Roles(...manager)
  @Get('users')
  users() { return this.db.user.findMany({ orderBy:{name:'asc'}, select:profile }); }

  @Roles(Role.ADMIN)
  @Post('users')
  async createUser(@Current() actor: Actor, @Body() body: unknown) {
    const { password, ...data } = input(z.object({
      name:label,email:z.string().email().max(200),role:z.nativeEnum(Role),
      password:z.string().min(12).max(72).refine(p=>Buffer.byteLength(p)<=72),
    }).strict(), body);
    const passwordHash = await bcrypt.hash(password,12);
    return this.db.$transaction(async tx=>{
      const user = await tx.user.create({data:{...data,email:data.email.toLowerCase(),passwordHash},select:profile});
      await tx.auditEvent.create({data:{entity:'user',entityId:user.id,label:user.email,actor:actor.name,action:'account created'}});
      return user;
    });
  }
}

@Module({ controllers: [WorkspaceController] })
export class WorkspaceModule {}
