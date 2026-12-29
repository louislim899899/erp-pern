import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, Module, NotFoundException,
  Param, Patch, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Direction, DocumentKind, DocumentStatus, Prisma, Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Response } from 'express';
import { z } from 'zod';
import { type Actor, canManage, Current, Roles } from './auth';
import { Database } from './db';
import { atDay, contains, day, decimal, id, input, label, list, money, notes, optionalId, round } from './input';
import { documentScope, projectScope, requireProject } from './policy';
import { openingSettlement } from './settlement';

const managers = [Role.ADMIN,Role.MANAGER] as const;
const writers = [...managers,Role.CLERK] as const;
const zero = new Prisma.Decimal(0);
const adjustment = money.default('0');
const version = z.number().int().positive();
const actionInput = z.object({ version, note:notes }).strict();

export const docInput = z.object({
  kind:z.nativeEnum(DocumentKind), direction:z.nativeEnum(Direction), number:label,
  date:day, dueDate:day.nullish(), projectId:optionalId, companyId:id, sourceId:optionalId,
  sourceReference:z.string().trim().max(200).nullish(), deliveryNumber:z.string().trim().max(200).nullish(),
  deliveryDate:day.nullish(), notes, terms:z.string().trim().max(250).nullish(),
  lines:z.array(z.object({
    description:label, unit:z.string().trim().max(40).nullish(), boq:z.string().trim().max(100).nullish(),
    quantity:decimal.refine(v=>Number(v)>0,'Quantity must be positive.'), unitPrice:decimal,
  }).strict()).min(1).max(500),
  shipping:adjustment, discount:adjustment, tax:adjustment, deposit:adjustment,
  jobLinks:z.array(z.object({jobId:id,groupNo:z.number().int().min(0).max(100000).default(0)}).strict()).max(200).default([]),
}).strict();
type DocInput = z.output<typeof docInput>;

export function calculateDocument(data: Pick<DocInput,'lines'|'shipping'|'tax'|'deposit'|'discount'>) {
  const lines = data.lines.map((line, i) => ({
    ...line, position:i+1, amount:round(new Prisma.Decimal(line.quantity).mul(line.unitPrice)),
  }));
  const subtotal = lines.reduce((sum,line)=>sum.plus(line.amount),zero);
  const total = subtotal.plus(data.shipping).plus(data.tax).minus(data.discount).minus(data.deposit);
  if (total.lt(0) || subtotal.gte('1000000000000000000') || total.gte('1000000000000000000')) {
    throw new BadRequestException('Review the quantities and adjustments. The invoice total must be within the allowed nonnegative range.');
  }
  return { lines, subtotal, total };
}
const docQuery = list.extend({
  kind:z.nativeEnum(DocumentKind).optional(), direction:z.nativeEnum(Direction).optional(), status:z.nativeEnum(DocumentStatus).optional(),
  projectId:id.optional(), companyId:id.optional(), from:day.optional(), to:day.optional(),
  sort:z.enum(['date','amount','number']).default('date'), order:z.enum(['asc','desc']).default('desc'),
});
const recordIncludes = {
  company:true, project:{select:{id:true,name:true,reference:true}}, source:{select:{id:true,number:true,kind:true,projectId:true}},
  successors:{select:{id:true,number:true,kind:true,status:true,total:true}},
  lines:{orderBy:{position:'asc'}}, approvals:{orderBy:{occurredAt:'desc'}},
  jobs:{include:{job:{select:{id:true,name:true,boq:true}}}},
  attachments:{select:{id:true,name:true,category:true,storageKey:true,size:true}},
} satisfies Prisma.DocumentInclude;

const sources: Partial<Record<DocumentKind,DocumentKind[]>> = {
  SALES_ORDER:['QUOTATION'], DELIVERY_ORDER:['SALES_ORDER','PURCHASE_ORDER'],
  PURCHASE_ORDER:['REQUISITION','QUOTATION'], GOODS_RECEIPT:['PURCHASE_ORDER'],
  INVOICE:['QUOTATION','SALES_ORDER','DELIVERY_ORDER','PURCHASE_ORDER','GOODS_RECEIPT'],
  PAYMENT:['INVOICE'],
};

function queryWhere(actor: Actor, q: z.output<typeof docQuery>): Prisma.DocumentWhereInput {
  return { ...documentScope(actor), archived:q.archived==='true', kind:q.kind,
    direction:q.direction, status:q.status, projectId:q.projectId, companyId:q.companyId,
    date:q.from||q.to ? { gte:atDay(q.from)??undefined, lte:atDay(q.to)??undefined } : undefined,
    OR:q.search ? [
      {number:contains(q.search)},{company:{name:contains(q.search)}},{project:{name:contains(q.search)}},
      {sourceReference:contains(q.search)},
    ] : undefined,
  };
}
function csvText(cell: unknown) {
  let value = String(cell ?? '');
  if (/^[=+@\-\t\r\n]/.test(value)) value = "'" + value;
  return '"' + value.replace(/"/g,'""') + '"';
}

@Controller('documents')
export class CommercialController {
  constructor(@Inject(Database) private db: Database) {}

  @Get()
  async list(@Current() actor: Actor, @Query() raw: unknown) {
    const q = input(docQuery, raw);
    const where = queryWhere(actor,q);
    const orderBy: Prisma.DocumentOrderByWithRelationInput = q.sort === 'amount' ? {total:{sort:q.order,nulls:'last'}} :
      q.sort === 'number' ? {number:q.order} : {date:{sort:q.order,nulls:'last'}};
    const [items,total] = await this.db.$transaction([
      this.db.document.findMany({where,orderBy:[orderBy,{createdAt:'desc'},{id:'asc'}],skip:(q.page-1)*q.size,take:q.size,
        include:{company:{select:{id:true,name:true}},project:{select:{id:true,name:true}}}}),
      this.db.document.count({where}),
    ]);
    return {items,total};
  }

  @Get('export')
  async export(@Current() actor: Actor, @Query() raw: unknown, @Res({passthrough:true}) res: Response) {
    const q = input(docQuery, raw);
    const where = queryWhere(actor,q);
    const items = await this.db.document.findMany({
      where,orderBy:[{date:'desc'},{id:'asc'}],take:10001,include:{company:true,project:true},
    });
    if(items.length>10000)throw new BadRequestException('Narrow the export using a date range or project filter.');
    const rows = [['Reference','Type','Direction','Date','Company','Project','Status','Total MYR'], ...items.map(r=>[
      r.number,r.kind,r.direction,r.date?.toISOString().slice(0,10),r.company?.name,r.project?.name,r.status,r.total?.toFixed(2),
    ])];
    res.setHeader('Content-Type','text/csv; charset=utf-8');
    res.setHeader('Content-Disposition','attachment; filename="powerlight-documents.csv"');
    return new StreamableFile(Buffer.from('\ufeff' + rows.map(row=>row.map(csvText).join(',')).join('\r\n')));
  }

  @Roles(...writers)
  @Get('check-number')
  async checkNumber(@Current() actor:Actor,@Query() raw:unknown) {
    const q=input(z.object({number:label,companyId:id,kind:z.nativeEnum(DocumentKind),direction:z.nativeEnum(Direction),excludeId:id.optional()}).strict(),raw);
    if(q.excludeId&&!await this.db.document.findFirst({where:{id:q.excludeId,...documentScope(actor)},select:{id:true}}))throw new NotFoundException('Document not found.');
    const found=await this.db.document.findFirst({where:{number:{equals:q.number,mode:'insensitive'},companyId:q.companyId,kind:q.kind,direction:q.direction,archived:false,status:{not:'VOID'},id:{not:q.excludeId}},select:{id:true}});
    return {exists:!!found};
  }

  @Get(':id')
  async detail(@Current() actor: Actor, @Param('id') key: string) {
    const row = await this.db.document.findFirst({where:{id:input(id,key),...documentScope(actor)},include:{...recordIncludes,successors:{...recordIncludes.successors,where:{...documentScope(actor),archived:false}}}});
    if (!row) throw new NotFoundException('Document not found.');
    const legacyPaid = row.kind==='INVOICE' ? openingSettlement(row) : zero;
    const paid = row.kind==='INVOICE' ? row.successors
      .filter(r=>r.kind==='PAYMENT'&&['RECORDED','APPROVED'].includes(r.status))
      .reduce((sum,r)=>sum.plus(r.total??0),legacyPaid) : null;
    return { ...row, source:canManage(actor)||row.source?.projectId===row.projectId?row.source:null, paid, legacyPaid, attachments:row.attachments.map(({ storageKey, ...file })=>({ ...file, available:!!storageKey })) };
  }

  async save(
    tx: Prisma.TransactionClient, actor: Actor, data: DocInput, existing?: {id:string;version:number},
  ) {
    if (data.dueDate && data.dueDate<data.date) throw new BadRequestException('Due date must be on or after the document date.');
    const project = data.projectId ? await requireProject(tx,actor,data.projectId) : null;
    if ((!project && (actor.role==='CLERK' || data.kind!=='QUOTATION')) || project?.archived) {
      throw new BadRequestException('Select an active project.');
    }
    if (!await tx.company.findFirst({where:{id:data.companyId,archived:false}})) throw new NotFoundException('Active company not found.');
    if (data.kind==='PAYMENT' && !data.sourceId) throw new BadRequestException('Select an invoice to allocate this payment to.');
    if (data.sourceId) {
      const source = await tx.document.findFirst({
        where:{id:data.sourceId,...documentScope(actor),archived:false},
      });
      const wrongPurchaseDirection = source?.kind==='PURCHASE_ORDER'&&(
        data.kind==='GOODS_RECEIPT'&&source.direction!=='OUTGOING' ||
        data.kind==='DELIVERY_ORDER'&&source.direction!=='INCOMING' ||
        data.kind==='INVOICE'&&source.direction===data.direction
      );
      if (!source || wrongPurchaseDirection || source.id===existing?.id || !(sources[data.kind]??[]).includes(source.kind) || source.projectId!==data.projectId || source.companyId!==data.companyId ||
         source.status==='VOID' || (data.kind==='PAYMENT' && source.direction===data.direction)) {
        throw new BadRequestException('Choose a compatible source document for the selected company and project.');
      }
    }
    if (data.jobLinks.some(link=>!data.projectId) ||
        await tx.job.count({where:{id:{in:[...new Set(data.jobLinks.map(link=>link.jobId))]},projectId:data.projectId,archived:false}})!==new Set(data.jobLinks.map(link=>link.jobId)).size) {
      throw new BadRequestException('Job links must belong to the document project.');
    }
    if (await tx.document.findFirst({where:{
      id:{not:existing?.id},kind:data.kind,direction:data.direction,companyId:data.companyId,
      number:{equals:data.number,mode:'insensitive'},archived:false,status:{not:'VOID'},
    }})) throw new ConflictException('This document number already exists for the selected company.');
    const amounts = calculateDocument(data);
    if (data.kind==='PAYMENT' && amounts.total.lte(0)) throw new BadRequestException('Payment amount must be greater than zero.');
    const { lines:__,jobLinks,...fields } = data;
    const docFields = {
      ...fields,date:atDay(data.date),dueDate:atDay(data.dueDate),deliveryDate:atDay(data.deliveryDate),
      subtotal:amounts.subtotal,total:amounts.total,
      lines:{create:amounts.lines},
      jobs:{create:jobLinks},
    } satisfies Prisma.DocumentUncheckedCreateInput;
    const row = existing ?
      await tx.document.update({ where:{id:existing.id,version:existing.version}, data:{
        ...docFields,version:{increment:1},lines:{deleteMany:{},create:amounts.lines},jobs:{deleteMany:{},create:jobLinks},
      } }) :
      await tx.document.create({data:docFields});
    await tx.auditEvent.create({data:{entity:'document',entityId:row.id,label:row.number,actor:actor.name,action:existing?'draft edited':'draft created'}});
    return row;
  }

  @Roles(...writers)
  @Post()
  create(@Current() actor: Actor, @Body() body: unknown) {
    const data = input(docInput,body);
    return this.db.serial(tx=>this.save(tx,actor,data));
  }

  @Roles(...writers)
  @Patch(':id')
  edit(@Current() actor: Actor,@Param('id') key: string,@Body() body: unknown) {
    const {version:expected,...data} = input(docInput.extend({version}),body);
    return this.db.serial(async tx=>{
      const row = await tx.document.findFirst({where:{id:input(id,key),...documentScope(actor)}});
      if(!row)throw new NotFoundException('Document not found.');
      if(row.version!==expected || row.status!=='DRAFT' || row.archived)throw new ConflictException('Only the current version of an active draft can be edited.');
      if(row.kind!==data.kind || row.direction!==data.direction)throw new BadRequestException('Document type and direction are fixed.');
      return this.save(tx,actor,data,{id:row.id,version:expected});
    });
  }

  @Roles(...writers)
  @Post(':id/submit')
  submit(@Current() actor: Actor,@Param('id') key: string,@Body() body: unknown) {
    return this.transition(actor,key,body,'PENDING_APPROVAL',['DRAFT'],'submitted');
  }

  @Roles(...managers)
  @Post(':id/approve')
  approve(@Current() actor: Actor,@Param('id') key: string,@Body() body: unknown) {
    return this.transition(actor,key,body,'APPROVED',['PENDING_APPROVAL','RECORDED'],'approved');
  }

  @Roles(...managers)
  @Post(':id/revoke')
  revoke(@Current() actor: Actor,@Param('id') key: string,@Body() body: unknown) {
    return this.transition(actor,key,body,'PENDING_APPROVAL',['APPROVED'],'revoked');
  }

  @Roles(...managers)
  @Post(':id/void')
  void(@Current() actor: Actor,@Param('id') key: string,@Body() body: unknown) {
    const parsed=input(actionInput.refine(b=>!!b.note,'Enter a reason to void this document.'),body);
    return this.transition(actor,key,parsed,'VOID',['RECORDED','APPROVED','PENDING_APPROVAL'],'voided');
  }

  private transition(actor:Actor,key:string,body:unknown,status:DocumentStatus,from:DocumentStatus[],decision:string) {
    const data = input(actionInput,body);
    return this.db.serial(async tx=>{
      const row = await tx.document.findFirst({where:{id:input(id,key),...documentScope(actor)}});
      if (!row) throw new NotFoundException('Document not found.');
      if (row.archived || !from.includes(row.status) || row.version!==data.version) throw new ConflictException('Refresh the document. Its state has changed.');
      if ((decision==='revoked'||decision==='voided') && (
          await tx.journal.count({where:{sourceId:row.id,status:'Posted'}}) ||
          await tx.stockMovement.count({where:{documentId:row.id}}))) {
        throw new ConflictException('Resolve posted journal entries or stock movements before changing this document.');
      }
      if ((decision==='revoked'||decision==='voided') && await tx.document.count({
        where:{sourceId:row.id,status:{in:['RECORDED','APPROVED']},archived:false},
      })) throw new ConflictException('Resolve recorded downstream documents before changing this one.');
      if (decision==='approved'&&row.kind==='PAYMENT') {
        const invoice = await tx.document.findFirst({where:{
          id:row.sourceId??'',kind:'INVOICE',status:{in:['APPROVED','RECORDED']},archived:false,
        }});
        if(!invoice?.total||!row.total)throw new ConflictException('The linked invoice must have a recorded balance.');
        const applied=await tx.document.aggregate({where:{
          sourceId:invoice.id,kind:'PAYMENT',status:{in:['RECORDED','APPROVED']},archived:false,
        },_sum:{total:true}});
        if((applied._sum.total??zero).plus(openingSettlement(invoice)).plus(row.total).gt(invoice.total))throw new ConflictException('Payment exceeds the remaining invoice balance.');
      }
      const updated = await tx.document.update({where:{id:row.id,version:data.version},data:{status,version:{increment:1}}});
      await tx.approval.create({data:{documentId:row.id,actor:actor.name,decision,occurredAt:new Date(),note:data.note}});
      await tx.auditEvent.create({data:{entity:'document',entityId:row.id,label:row.number,actor:actor.name,action:decision}});
      return updated;
    });
  }

  @Roles(...writers)
  @Delete(':id')
  @HttpCode(204)
  async deleteDraft(@Current() actor: Actor,@Param('id') key: string) {
    const result=await this.db.document.updateMany({
      where:{id:input(id,key),...documentScope(actor),status:'DRAFT',archived:false},
      data:{archived:true,version:{increment:1}},
    });
    if (!result.count) throw new ConflictException('Only an active draft can be archived.');
  }
}

const fileRoot = () => resolve(process.env.FILE_ROOT || 'storage');
const safeKey = /^[\da-f-]{36}(?:\.[\w]+)?$/i;
function contentType(bytes:Buffer) {
  if(bytes.subarray(0,5).toString()==='%PDF-')return 'application/pdf';
  if(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  return null;
}

@Controller()
class FilesController {
  constructor(@Inject(Database) private db: Database) {}

  @Roles(...writers)
  @Post('documents/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits:{fileSize:12*1024*1024,files:1,fields:0} }))
  async upload(@Current() actor:Actor,@Param('id') key:string,@UploadedFile() file?:{buffer:Buffer;originalname:string;size:number}) {
    const document=await this.db.document.findFirst({where:{id:input(id,key),...documentScope(actor),archived:false,status:{not:'VOID'}}});
    if(!document)throw new NotFoundException('Document not found.');
    const mediaType=file && contentType(file.buffer);
    if(!file||!mediaType)throw new BadRequestException('Upload a PDF, PNG or JPEG file.');
    const storageKey=randomUUID();
    await mkdir(fileRoot(),{recursive:true,mode:0o700});
    const pathname=resolve(fileRoot(),storageKey);
    await writeFile(pathname,file.buffer,{flag:'wx',mode:0o600});
    try {
      const result=await this.db.attachment.create({data:{
        documentId:document.id,storageKey,mediaType,size:file.size,category:'Supporting document',
        name:file.originalname.split(/[/\\]/).pop()?.replace(/[\x00-\x1f\x7f]/g,'').slice(0,180)||'Attachment',
      }});
      return {id:result.id,name:result.name,available:true};
    } catch(error) {
      await rm(pathname,{force:true});
      throw error;
    }
  }

  @Roles(...writers)
  @Post('projects/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits:{fileSize:12*1024*1024,files:1,fields:0} }))
  async uploadProject(@Current() actor:Actor,@Param('id') key:string,@UploadedFile() file?:{buffer:Buffer;originalname:string;size:number}) {
    const project=await requireProject(this.db,actor,input(id,key));
    if(project.archived)throw new BadRequestException('Project is archived.');
    const mediaType=file && contentType(file.buffer);
    if(!file||!mediaType)throw new BadRequestException('Upload a PDF, PNG or JPEG file.');
    const storageKey=randomUUID(); await mkdir(fileRoot(),{recursive:true,mode:0o700});
    const pathname=resolve(fileRoot(),storageKey); await writeFile(pathname,file.buffer,{flag:'wx',mode:0o600});
    try { const result=await this.db.attachment.create({data:{projectId:project.id,storageKey,mediaType,size:file.size,category:'Project evidence',name:file.originalname.split(/[/\\]/).pop()?.replace(/[\x00-\x1f\x7f]/g,'').slice(0,180)||'Attachment'}}); return {id:result.id,name:result.name,available:true}; }
    catch(error){await rm(pathname,{force:true});throw error;}
  }

  @Get('attachments/:id/download')
  async download(@Current() actor:Actor,@Param('id') key:string) {
    const file=await this.db.attachment.findFirst({ where:{
      id:input(id,key),
      OR:canManage(actor)?undefined:[{document:documentScope(actor)},{project:projectScope(actor)},{job:{project:projectScope(actor)}}],
    } });
    if(!file?.storageKey||!safeKey.test(file.storageKey))throw new NotFoundException('Attachment contents were not imported or are unavailable.');
    const path=resolve(fileRoot(),file.storageKey);
    const meta=await stat(path).catch(()=>null);
    if(!meta?.isFile())throw new NotFoundException('Attachment contents are unavailable.');
    return new StreamableFile(createReadStream(path),{
      length:meta.size,type:'application/octet-stream',
      disposition:"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)),
    });
  }
}
@Module({controllers:[CommercialController,FilesController]})
export class CommercialModule {}
