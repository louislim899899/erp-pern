import { BadRequestException, Body, ConflictException, Controller, Get, Inject, Injectable, Module, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Query, StreamableFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Direction, DocumentKind, Prisma, Role } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { type Actor, canManage, Current, Roles } from './auth';
import { CommercialController, calculateDocument, docInput } from './commercial';
import { Database } from './db';
import { id, input, money } from './input';
import { projectScope, requireProject } from './policy';

const root=()=>resolve(process.env.FILE_ROOT||'storage');
type Upload={buffer:Buffer;originalname:string;size:number};
const media=(b:Buffer)=>b.subarray(0,5).toString()==='%PDF-'?'application/pdf':b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'image/png':b[0]===255&&b[1]===216&&b[2]===255?'image/jpeg':null;
const safeSelect={id:true,name:true,kind:true,direction:true,mediaType:true,size:true,status:true,result:true,error:true,projectId:true,documentId:true,version:true,createdAt:true,updatedAt:true} as const;
async function accessible(db:Database,actor:Actor,key:string){
  const row=await db.invoiceIntake.findFirst({where:{id:input(id,key),...(canManage(actor)?{}:{uploaderId:actor.id})}});
  if(!row)throw new NotFoundException('Invoice upload not found.');
  if(!canManage(actor)&&row.projectId)await requireProject(db,actor,row.projectId);
  return row;
}

@Injectable()
class IntakeWorker implements OnModuleInit,OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private running=false;
  constructor(@Inject(Database) private db:Database){}
  onModuleInit(){this.timer=setInterval(()=>void this.tick(),3000);this.timer.unref();}
  onModuleDestroy(){if(this.timer)clearInterval(this.timer);}
  private async tick(){
    if(this.running||!process.env.INVOICE_EXTRACTION_URL||!process.env.INVOICE_EXTRACTION_TOKEN)return;
    this.running=true;
    try {
      const now=new Date();
      const candidate=await this.db.invoiceIntake.findFirst({where:{OR:[{status:'QUEUED',OR:[{leaseUntil:null},{leaseUntil:{lt:now}}]},{status:'PROCESSING',leaseUntil:{lt:now}}]},orderBy:{createdAt:'asc'}});
      if(!candidate)return;
      if(candidate.attempt>=3){await this.db.invoiceIntake.updateMany({where:{id:candidate.id,status:candidate.status,attempt:candidate.attempt},data:{status:'FAILED',error:'Processing could not be completed. Retry from the inbox.',leaseUntil:null}});return;}
      const claimed=await this.db.invoiceIntake.updateMany({where:{id:candidate.id,status:candidate.status,attempt:candidate.attempt},data:{status:'PROCESSING',attempt:{increment:1},leaseUntil:new Date(Date.now()+900000),error:null}});
      if(!claimed.count)return;
      const attempt=candidate.attempt+1;
      try {
        const bytes=await readFile(resolve(root(),candidate.storageKey));
        const form=new FormData();form.append('invoice_file',new Blob([new Uint8Array(bytes)],{type:candidate.mediaType}),candidate.name);form.append('document_kind',candidate.kind);form.append('document_direction',candidate.direction);
        const response=await fetch(process.env.INVOICE_EXTRACTION_URL!,{method:'POST',headers:{'X-Powerlight-Token':process.env.INVOICE_EXTRACTION_TOKEN!},body:form,signal:AbortSignal.timeout(780000)});
        if(!response.ok)throw new Error('Extraction service returned '+response.status);
        const reader=response.body?.getReader();
        if(!reader)throw new Error('Extraction response was empty');
        const chunks:Uint8Array[]=[];
        let responseSize=0;
        for(;;){
          const chunk=await reader.read();
          if(chunk.done)break;
          responseSize+=chunk.value.byteLength;
          if(responseSize>1024*1024){await reader.cancel();throw new Error('Extraction response exceeds size limit');}
          chunks.push(chunk.value);
        }
        const payload:unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(!payload||typeof payload!=='object'||Array.isArray(payload)||typeof (payload as Record<string,unknown>).needs_review!=='boolean')throw new Error('Invalid extraction response');
        await this.db.invoiceIntake.updateMany({where:{id:candidate.id,status:'PROCESSING',attempt},data:{status:'REVIEW',result:payload as Prisma.InputJsonValue,leaseUntil:null,version:{increment:1}}});
      }catch {
        await this.db.invoiceIntake.updateMany({where:{id:candidate.id,status:'PROCESSING',attempt},data:{status:attempt<3?'QUEUED':'FAILED',error:'Extraction failed. Check the service and retry.',leaseUntil:attempt<3?new Date(Date.now()+Math.min(60000,5000*2**(attempt-1))+Math.floor(Math.random()*1000)):null}});
      }
    }catch(error){console.error('Invoice intake worker error',error instanceof Error?error.name:'unknown');}
    finally{this.running=false;}
  }
}

@Controller('invoice-intake')
@Roles(Role.ADMIN,Role.MANAGER,Role.CLERK)
class IntakeController {
  constructor(@Inject(Database) private db:Database){}
  @Post()
  @UseInterceptors(FilesInterceptor('files',10,{limits:{fileSize:12*1024*1024,files:10,fields:3}}))
  async upload(@Current() actor:Actor,@UploadedFiles() files:Upload[],@Body() raw:unknown){
    const data=input(z.object({projectId:z.union([id,z.literal('')]).optional(),kind:z.nativeEnum(DocumentKind).default('INVOICE'),direction:z.nativeEnum(Direction).default('INCOMING')}).strict(),raw);
    if(data.kind==='PAYMENT')throw new BadRequestException('Payment scanning is not supported.');
    if(!files?.length)throw new BadRequestException('Select at least one file.');
    if(data.projectId)await requireProject(this.db,actor,data.projectId);
    if(files.some(f=>!media(f.buffer)))throw new BadRequestException('Upload PDF, PNG or JPEG files.');
    const fingerprints=files.map(file=>createHash('sha256').update(file.buffer).digest('hex'));
    if(new Set(fingerprints).size!==fingerprints.length || await this.db.invoiceIntake.count({where:{fingerprint:{in:fingerprints}}}))throw new ConflictException('This file has already been uploaded for invoice review.');
    await mkdir(root(),{recursive:true,mode:0o700});
    const keys:string[]=[];
    try {
      const records=[];
      for(const file of files){
        const key=randomUUID();keys.push(key);
        await writeFile(resolve(root(),key),file.buffer,{flag:'wx',mode:0o600});
        records.push({storageKey:key,name:file.originalname.split(/[/\\]/).pop()?.replace(/[\x00-\x1f\x7f]/g,'').slice(0,180)||'Invoice',mediaType:media(file.buffer)!,size:file.size,fingerprint:createHash('sha256').update(file.buffer).digest('hex'),uploaderId:actor.id,projectId:data.projectId||null,kind:data.kind,direction:data.direction});
      }
      return await this.db.$transaction(records.map(data=>this.db.invoiceIntake.create({data,select:safeSelect})));
    }catch(error){await Promise.all(keys.map(key=>rm(resolve(root(),key),{force:true})));if(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002')throw new ConflictException('This file has already been uploaded for invoice review.');throw error;}
  }
  @Get()
  async list(@Current() actor:Actor,@Query() raw:unknown){
    const filter=input(z.object({kind:z.nativeEnum(DocumentKind).optional(),direction:z.nativeEnum(Direction).optional()}).strict(),raw);
    const projectIds=canManage(actor)?undefined:(await this.db.project.findMany({where:projectScope(actor),select:{id:true}})).map(p=>p.id);
    return this.db.invoiceIntake.findMany({where:{...filter,...(canManage(actor)?{}:{uploaderId:actor.id,OR:[{projectId:null},{projectId:{in:projectIds}}]})},select:safeSelect,orderBy:{createdAt:'desc'},take:200});
  }
  @Get(':id')
  async get(@Current() actor:Actor,@Param('id') key:string){const row=await accessible(this.db,actor,key);const {storageKey:_,fingerprint:__,uploaderId:___,attempt:____,leaseUntil:_____,...safe}=row;return safe;}
  @Get(':id/file')
  async file(@Current() actor:Actor,@Param('id') key:string){const row=await accessible(this.db,actor,key);return new StreamableFile(createReadStream(resolve(root(),row.storageKey)),{type:row.mediaType,disposition:'inline'});}
  @Post(':id/retry')
  async retry(@Current() actor:Actor,@Param('id') key:string){const row=await accessible(this.db,actor,key);const updated=await this.db.invoiceIntake.updateMany({where:{id:row.id,status:{in:['FAILED','REVIEW']}},data:{status:'QUEUED',attempt:0,result:Prisma.DbNull,error:null,leaseUntil:null,version:{increment:1}}});if(!updated.count)throw new ConflictException('The upload cannot be retried in its current state.');return {id:row.id,status:'QUEUED'};}
  @Post(':id/convert')
  async convert(@Current() actor:Actor,@Param('id') key:string,@Body() raw:unknown){
    const row=await accessible(this.db,actor,key);
    const data=input(z.object({version:z.number().int().positive(),document:docInput,reviewedAmounts:z.object({lines:z.array(money),subtotal:money,total:money}).strict().optional()}).strict(),raw);
    if(data.reviewedAmounts){
      const calculated=calculateDocument(data.document);
      const reviewed=data.reviewedAmounts;
      if(reviewed.lines.length!==calculated.lines.length || calculated.lines.some((line,index)=>!line.amount.eq(reviewed.lines[index])) || !calculated.subtotal.eq(reviewed.subtotal) || !calculated.total.eq(reviewed.total)) throw new BadRequestException('Reviewed line amounts, subtotal and total must match the calculated invoice amounts.');
    }
    if(data.document.kind!==row.kind||data.document.direction!==row.direction)throw new BadRequestException('The document type and direction must match the scan.');
    return this.db.serial(async tx=>{
      const current=await tx.invoiceIntake.findUnique({where:{id:row.id}});
      if(!current||current.status!=='REVIEW'||current.version!==data.version)throw new ConflictException('Refresh the invoice review.');
      const document=await new CommercialController(this.db).save(tx,actor,data.document);
      await tx.attachment.create({data:{documentId:document.id,storageKey:current.storageKey,name:current.name,mediaType:current.mediaType,size:current.size,category:'Scanned document'}});
      await tx.invoiceIntake.update({where:{id:current.id},data:{status:'CONVERTED',documentId:document.id,version:{increment:1}}});
      return document;
    });
  }
}
@Module({controllers:[IntakeController],providers:[IntakeWorker]})
export class InvoiceIntakeModule {}
