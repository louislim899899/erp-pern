import { BadRequestException, Body, ConflictException, Controller, Get, Inject, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { type Actor, Current, Roles } from './auth';
import { Database } from './db';
import { atDay, contains, day, decimal, id, input, label, notes } from './input';

const managers=[Role.ADMIN,Role.MANAGER] as const;
const product=z.object({code:label,name:label,unit:z.string().max(40).nullish(),category:z.string().max(100).nullish(),description:notes,archived:z.boolean().optional()}).strict();
const movement=z.object({
  productId:id,warehouseId:id,toWarehouseId:id.optional(),documentId:id.nullish(),quantity:decimal.refine(n=>+n>0),
  kind:z.enum(['Receipt','Issue','Add adjustment','Subtract adjustment','Transfer']),date:day,reference:z.string().max(200).nullish(),note:notes,
}).strict();
const zero=new Prisma.Decimal(0);

@Controller('inventory')
class InventoryController {
  constructor(@Inject(Database) private db:Database){}
  @Get('products')
  products(@Query() raw:unknown){
    const {search}=input(z.object({search:z.string().max(200).optional()}),raw);
    return this.db.product.findMany({where:{archived:false,OR:search?[{name:contains(search)},{code:contains(search)}]:undefined},orderBy:{name:'asc'},take:500});
  }

  @Roles(...managers)
  @Post('products')
  createProduct(@Body() raw:unknown) {return this.db.product.create({data:input(product,raw)});}

  @Roles(...managers)
  @Patch('products/:id')
  editProduct(@Param('id') key:string,@Body() raw:unknown) {
    return this.db.product.update({where:{id:input(id,key)},data:input(product,raw)});
  }

  @Get('warehouses')
  warehouses(){return this.db.warehouse.findMany({orderBy:{name:'asc'}});}

  @Roles(...managers)
  @Post('warehouses')
  createWarehouse(@Body() raw:unknown){return this.db.warehouse.create({data:input(z.object({name:label}).strict(),raw)});}

  @Get('movements')
  movements(){return this.db.stockMovement.findMany({orderBy:[{date:'desc'},{id:'desc'}],include:{product:true,warehouse:true,document:{select:{id:true,number:true}}},take:500});}

  @Get('balances')
  async balances(){
    const records=await this.db.stockMovement.groupBy({by:['productId','warehouseId'],_sum:{quantity:true}});
    const [products,warehouses] = await this.db.$transaction([
      this.db.product.findMany({where:{id:{in:[...new Set(records.map(x=>x.productId))]}}}),
      this.db.warehouse.findMany({where:{id:{in:[...new Set(records.map(x=>x.warehouseId))]}}}),
    ]);
    const productById=new Map(products.map(p=>[p.id,p]));
    const warehouseById=new Map(warehouses.map(w=>[w.id,w]));
    return records.map(r=>({...r,product:productById.get(r.productId),warehouse:warehouseById.get(r.warehouseId),quantity:r._sum.quantity}));
  }

  @Roles(...managers)
  @Post('movements')
  move(@Current() actor:Actor,@Body() raw:unknown){
    const data=input(movement,raw);
    const isTransfer=data.kind==='Transfer';
    if(isTransfer&&(!data.toWarehouseId||data.toWarehouseId===data.warehouseId))throw new BadRequestException('Choose a different destination warehouse.');
    return this.db.serial(async tx=>{
      if(data.documentId){
        const document=await tx.document.findFirst({where:{id:data.documentId,archived:false,status:{in:['APPROVED','RECORDED']}}});
        const expected=data.kind==='Receipt'?'GOODS_RECEIPT':data.kind==='Issue'?'DELIVERY_ORDER':null;
        if(!document || !expected || document.kind!==expected)throw new BadRequestException('Link a recorded receiving note for a receipt or a recorded delivery order for an issue.');
      }
      const qty=new Prisma.Decimal(data.quantity);
      const outgoing=isTransfer||data.kind==='Issue'||data.kind==='Subtract adjustment';
      if(outgoing){
        const old=await tx.stockMovement.aggregate({where:{productId:data.productId,warehouseId:data.warehouseId},_sum:{quantity:true}});
        if((old._sum.quantity??zero).lt(qty))throw new ConflictException('This warehouse does not have enough stock.');
      }
      const record={productId:data.productId,warehouseId:data.warehouseId,quantity:outgoing?qty.negated():qty,
        kind:data.kind,date:atDay(data.date),documentId:data.documentId,reference:data.reference,note:data.note};
      const added=await tx.stockMovement.create({data:record});
      if(isTransfer)await tx.stockMovement.create({data:{...record,quantity:qty,warehouseId:data.toWarehouseId!}});
      await tx.auditEvent.create({data:{entity:'stock',entityId:added.id,actor:actor.name,label:data.reference||data.kind,action:data.kind}});
      return added;
    });
  }
}
@Module({controllers:[InventoryController]})
export class InventoryModule {}
