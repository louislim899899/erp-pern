import { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { mapLegacy } from './legacy-map';
import { detectPrefix, parseDump, readDump } from './phpmyadmin';

async function fileIndex(root: string, wanted: Set<string>) {
  const files = new Map<string, string[]>();
  const directories = [resolve(root)];
  while (directories.length) {
    const dir = directories.pop()!;
    for (const entry of await readdir(dir, {withFileTypes:true})) {
      if (entry.isSymbolicLink()) continue;
      const path = resolve(dir,entry.name);
      if(entry.isDirectory())directories.push(path);
      else if(entry.isFile()&&wanted.has(entry.name))files.set(entry.name,[...(files.get(entry.name)??[]),path]);
    }
  }
  return files;
}

async function main() {
  const {values, positionals} = parseArgs({
    allowPositionals:true,
    options:{apply:{type:'boolean'},source:{type:'string',default:'yii2'},prefix:{type:'string'},files:{type:'string'},help:{type:'boolean'}},
  });
  if(values.help||positionals.length!==1) {
    console.log('Usage: npm run import:legacy -- export.sql[.gz] [--prefix e_] [--source yii2] [--files /path/to/legacy-files] [--apply]');
    if(!values.help)process.exitCode=1;
    return;
  }
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(values.source))throw new Error('Choose a source name with 1–64 letters, digits, hyphens or underscores.');
  const sql=await readDump(positionals[0]);
  const sha256=createHash('sha256').update(sql).digest('hex');
  const tables=parseDump(sql);
  const prefix=detectPrefix(tables,values.prefix);
  const mapped=mapLegacy(tables,prefix,values.source);
  const index=values.files ? await fileIndex(values.files,new Set(mapped.attachments.flatMap(f=>f.filename?[f.filename]:[]))) : new Map<string,string[]>();
  const fileCopies=new Map<string,{path:string;size:number}>();
  for(const entry of mapped.attachments) {
    const candidates=entry.filename?index.get(entry.filename)??[]:[];
    if(candidates.length!==1)continue;
    const meta=await stat(candidates[0]);
    if(meta.size>2147483647)continue;
    entry.attachment.storageKey=entry.attachment.id!;
    entry.attachment.size=meta.size;
    fileCopies.set(entry.attachment.storageKey,{path:candidates[0],size:meta.size});
  }
  const report={ source:values.source,prefix,sha256,counts:mapped.counts,attachmentContent:fileCopies.size,
    attachmentMetadataOnly:mapped.attachments.length-fileCopies.size,issues:mapped.issues,unmappedTables:mapped.omitted,
    historicalActorsOnly:true,previousPurchaseOrderSchema:mapped.preRename };
  console.log(JSON.stringify(report,null,2));
  if(!values.apply) {
    console.log('Preview only. Pass --apply after reviewing the reconciliation report.');
    return;
  }
  if(!process.env.DATABASE_URL)throw new Error('Configure DATABASE_URL before importing.');
  const db=new PrismaClient();
  const newFiles:string[]=[];
  const store=resolve(process.env.FILE_ROOT||'storage');
  let committed=false;
  try {
    const result=await db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(18429150)::text`;
      const previous=await tx.importRun.findFirst({where:{source:values.source}});
      if(previous?.sha256===sha256) {
        let restored=0;
        for(const [id,file] of fileCopies){
          const row=await tx.attachment.findUnique({where:{id}});
          if(!row)continue;
          await mkdir(store,{recursive:true,mode:0o700});
          try {await copyFile(file.path,resolve(store,id),constants.COPYFILE_EXCL);newFiles.push(resolve(store,id));}
          catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
          if(!row.storageKey){
            await tx.attachment.update({where:{id},data:{storageKey:id,size:file.size}});
            restored++;
          }
        }
        if(restored){
          const count=await tx.attachment.count({where:{legacyKey:{startsWith:values.source+':'+prefix+'file_map:'},storageKey:{not:null}}});
          await tx.importRun.update({where:{id:previous.id},data:{counts:{...report,attachmentContent:count,attachmentMetadataOnly:mapped.attachments.length-count}}});
        }
        return 'This snapshot was already imported. Added file contents to '+restored+' existing attachment records.';
      }
      if(previous)throw new Error('This source name is already associated with a different snapshot. Reconcile changes in a separate PostgreSQL database before importing.');
      await chunks(mapped.companies,rows=>tx.company.createMany({data:rows}));
      await chunks(mapped.projects,rows=>tx.project.createMany({data:rows}));
      await chunks(mapped.costs,rows=>tx.projectCost.createMany({data:rows}));
      await chunks(mapped.jobs,rows=>tx.job.createMany({data:rows}));
      for(const {id,parentId} of mapped.parents)await tx.job.update({where:{id},data:{parentId}});
      await chunks(mapped.documents,rows=>tx.document.createMany({data:rows}));
      for(const {id,sourceId} of mapped.docSources)await tx.document.update({where:{id},data:{sourceId}});
      await chunks(mapped.lines,rows=>tx.documentLine.createMany({data:rows}));
      await chunks(mapped.approvals,rows=>tx.approval.createMany({data:rows}));
      await chunks(mapped.jobDocuments,rows=>tx.jobDocument.createMany({data:rows}));
      await chunks(mapped.products,rows=>tx.product.createMany({data:rows}));
      if(mapped.movements.length){
        await tx.warehouse.create({data:{id:mapped.warehouseId,name:'Legacy inventory · '+values.source}});
        await chunks(mapped.movements,rows=>tx.stockMovement.createMany({data:rows}));
      }
      if(fileCopies.size){
        await mkdir(store,{recursive:true,mode:0o700});
        for(const [id,file] of fileCopies){
          const path=resolve(store,id);
          await copyFile(file.path,path,constants.COPYFILE_EXCL);
          newFiles.push(path);
        }
      }
      await chunks(mapped.attachments.map(f=>f.attachment),rows=>tx.attachment.createMany({data:rows}));
      await tx.importRun.create({data:{source:values.source,sha256,counts:report}});
      return 'Imported and committed to PostgreSQL.';
    },{timeout:180000,maxWait:10000});
    committed=true;
    console.log(result);
  } finally {
    if(!committed)await Promise.all(newFiles.map(path=>rm(path,{force:true})));
    await db.$disconnect();
  }
}

async function chunks<T>(rows:T[],write:(rows:T[])=>Promise<unknown>) {
  for(let offset=0;offset<rows.length;offset+=500)await write(rows.slice(offset,offset+500));
}
main().catch(error=>{console.error(error instanceof Error?error.message:'The import failed.');process.exitCode=1;});
