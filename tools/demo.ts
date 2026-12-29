import { DocumentKind, Direction, PrismaClient } from '@prisma/client';
import { stableId } from './legacy-map';

const db=new PrismaClient();
const demoId=(key:string)=>stableId('powerlight-demo:'+key);
async function main(){
  if(process.env.NODE_ENV==='production')throw new Error('The sample dataset is available in development only.');
  await db.$transaction(async tx=>{
    const client=await tx.company.upsert({where:{id:demoId('client')},update:{},create:{id:demoId('client'),name:'Sentral Property Group',category:'Customer',email:'projects@sentral.example'}});
    const supplier=await tx.company.upsert({where:{id:demoId('supplier')},update:{},create:{id:demoId('supplier'),name:'Lintas Cable Supply',category:'Supplier',email:'accounts@lintas.example'}});
    const second=await tx.company.upsert({where:{id:demoId('second')},update:{},create:{id:demoId('second'),name:'Terang Switchgear',category:'Supplier'}});
    const project=await tx.project.upsert({where:{id:demoId('project')},update:{},create:{
      id:demoId('project'),name:'Menara Sentral Fit-out',reference:'PL-26001',status:'In progress',value:'284500.00',
      companyId:client.id,address:'Kuala Lumpur',description:'LV distribution, cable containment and final circuit works.',
      startDate:new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth()-5,3)),
    }});
    const other=await tx.project.upsert({where:{id:demoId('other')},update:{},create:{
      id:demoId('other'),name:'Shah Alam Distribution Hub',reference:'PL-26002',status:'Pending',value:'438000.00',companyId:client.id,address:'Shah Alam, Selangor',
    }});
    const parent=await tx.job.upsert({where:{id:demoId('job')},update:{},create:{id:demoId('job'),projectId:project.id,boq:'1.0',name:'Main LV distribution',progress:100,status:'Completed',cost:'45000.00'}});
    await tx.job.createMany({skipDuplicates:true,data:[
      {id:demoId('job-child'),projectId:project.id,parentId:parent.id,boq:'1.1',name:'Install main switchboard',unit:'ea',quantity:2,progress:100,status:'Completed'},
      {id:demoId('job-two'),projectId:project.id,boq:'2.0',name:'Cable containment',unit:'m',quantity:420,progress:64},
    ]});
    const now=new Date();
    const day=(i:number,d:number)=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+i,Math.min(d,now.getUTCDate())));
    const date=day(0,14);
    const po=await tx.document.upsert({where:{id:demoId('po')},update:{},create:{id:demoId('po'),number:'PO-0624',kind:'PURCHASE_ORDER',direction:'OUTGOING',status:'APPROVED',date,projectId:project.id,companyId:supplier.id,subtotal:18450,total:18450}});
    await tx.document.upsert({where:{id:demoId('review')},update:{},create:{
      id:demoId('review'),number:'INV-2408',kind:'INVOICE',direction:'INCOMING',status:'PENDING_APPROVAL',date,projectId:project.id,companyId:supplier.id,sourceId:po.id,
      notes:'Cables and containment for Level 12.',subtotal:18450,total:18450,
      lines:{create:[{position:1,description:'4C × 16 mm² XLPE cable',quantity:300,unitPrice:48,amount:14400,unit:'m'},
        {position:2,description:'GI cable tray and fittings',quantity:45,unitPrice:90,amount:4050,unit:'ea'}]},
      jobs:{create:{jobId:parent.id,groupNo:1}},
    }});
    for(let i=-5;i<=0;i++){
      const offset=i+5;
      const values=[
        {kind:'INVOICE',direction:'OUTGOING',number:'SI-'+(1086+offset),amount:[74500,98100,82250,118400,104050,125600][offset],companyId:client.id,projectId:project.id,note:'Progress claim for electrical works'},
        {kind:'INVOICE',direction:'INCOMING',number:'SUP-'+(2400+offset),amount:[37700,49020,43980,67810,58800,72820][offset],companyId:second.id,projectId:other.id,note:'Electrical materials and installation support'},
      ] as const;
      for(const row of values) await tx.document.upsert({where:{id:demoId(row.number)},update:{},create:{
        id:demoId(row.number),number:row.number,kind:row.kind as DocumentKind,direction:row.direction as Direction,status:'RECORDED',
        date:day(i,12),companyId:row.companyId,projectId:row.projectId,subtotal:row.amount,total:row.amount,
        lines:{create:{position:1,description:row.note,quantity:1,unitPrice:row.amount,amount:row.amount}},
      }});
    }
    await tx.account.createMany({skipDuplicates:true,data:[
      {code:'1000',name:'Cash and bank',type:'ASSET'},{code:'1100',name:'Accounts receivable',type:'ASSET'},
      {code:'2100',name:'Accounts payable',type:'LIABILITY'},{code:'3100',name:'Retained earnings',type:'EQUITY'},
      {code:'4100',name:'Contract revenue',type:'REVENUE'},{code:'5100',name:'Project materials cost',type:'EXPENSE'},
    ]});
  });
  console.log('Powerlight sample records are available.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
