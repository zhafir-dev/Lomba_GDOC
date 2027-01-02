import 'dotenv/config';
import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaPg} from '@prisma/adapter-pg';
const require=createRequire(import.meta.url);
const {PrismaClient}=require('../generated/prisma');
const url=new URL(process.env.DATABASE_URL);
if(url.pathname!=='/farmstock_mvp9_test') throw new Error('Gunakan farmstock_mvp9_test, bukan database demo/lama.');
const prisma=new PrismaClient({adapter:new PrismaPg({connectionString:url.toString()})});
const key=randomUUID();
let owner,staff,flock,item,b1,b2,run,plan;
const date=(offset)=>{const d=new Date(); d.setUTCDate(d.getUTCDate()+offset);d.setUTCHours(0,0,0,0);return d};
const movement=(batchId,type,quantity,userId=owner.id,requestKey=randomUUID(),notes=null)=>prisma.stockMovement.create({data:{batchId,type,quantity,userId,requestKey,notes}});
before(async()=>{
 owner=await prisma.user.create({data:{name:'Owner test',email:'owner-'+key+'@example.invalid',passwordHash:'test-only-not-login',role:'owner'}});
 staff=await prisma.user.create({data:{name:'Staff test',email:'staff-'+key+'@example.invalid',passwordHash:'test-only-not-login',role:'staff'}});
 flock=await prisma.flock.create({data:{name:'Test flock',breedType:'broiler',population:2000,hatchDate:date(-20)}});
 item=await prisma.item.create({data:{name:'Feed '+key,category:'feed',unit:'kg',expiryRequired:true}});
 b1=await prisma.batch.create({data:{itemId:item.id,batchCode:'test-A',arrivalDate:date(-3),expiryDate:date(5)}});
 b2=await prisma.batch.create({data:{itemId:item.id,batchCode:'test-B',arrivalDate:date(-3),expiryDate:date(15)}});
 await movement(b1.id,'in',20);
 await movement(b2.id,'in',40);
 run=await prisma.analysisRun.create({data:{triggeredByUserId:staff.id,status:'success',finishedAt:new Date(),inputSnapshot:{itemId:item.id},aiSummaryLog:{result:'recommendation'}}});
 plan=await prisma.purchasePlan.create({data:{runId:run.id,itemId:item.id,suggestedQty:20,estimatedCost:160000,supplierSnapshot:{name:'test',pricePerUnit:8000,unit:'kg',leadTimeDays:2},aiReason:'Test'}});
});
after(()=>prisma.$disconnect());
test('receipt updates balance and initial_qty',async()=>{
 const b=await prisma.batch.findUniqueOrThrow({where:{id:b1.id}});
 assert.equal(Number(b.remainingQty),20);assert.equal(Number(b.initialQty),20);
});
test('FEFO rejects later batch before earlier batch',async()=>{
 await assert.rejects(movement(b2.id,'out',1,staff.id),/FEFO/);
});
test('nonnegative stock and atomic multi-batch FEFO',async()=>{
 await assert.rejects(movement(b1.id,'out',21,staff.id),/Insufficient/);
 await prisma.$transaction(async tx=>{
   const requestKey=randomUUID();
   await tx.stockMovement.create({data:{batchId:b1.id,type:'out',quantity:20,userId:staff.id,flockId:flock.id,requestKey}});
   await tx.stockMovement.create({data:{batchId:b2.id,type:'out',quantity:5,userId:staff.id,flockId:flock.id,requestKey}});
 });
 assert.equal(Number((await prisma.batch.findUniqueOrThrow({where:{id:b1.id}})).remainingQty),0);
 assert.equal(Number((await prisma.batch.findUniqueOrThrow({where:{id:b2.id}})).remainingQty),35);
});
test('duplicate movement blocked without second debit',async()=>{
 const k=randomUUID();
 await movement(b2.id,'out',1,staff.id,k);
 await assert.rejects(movement(b2.id,'out',1,staff.id,k));
 assert.equal(Number((await prisma.batch.findUniqueOrThrow({where:{id:b2.id}})).remainingQty),34);
});
test('feed rule rejects overlapping age ranges',async()=>{
 const base={flockId:flock.id,itemId:item.id,kgPerBirdDay:.08,sourceNote:'test'};
 await prisma.feedRule.create({data:{...base,ageFromDays:15,ageToDays:21}});
 await assert.rejects(prisma.feedRule.create({data:{...base,ageFromDays:21,ageToDays:28}}),/Overlapping/);
});
test('required expiry and directly edited balances blocked',async()=>{
 await assert.rejects(prisma.batch.create({data:{itemId:item.id,batchCode:'no-exp',arrivalDate:date(-1)}}),/Expiry date required/);
 await assert.rejects(prisma.batch.update({where:{id:b2.id},data:{remainingQty:100}}),/Change balance/);
});
test('owner-only approval, no stock mutation',async()=>{
 await assert.rejects(prisma.purchasePlan.update({where:{id:plan.id},data:{status:'approved',decidedAt:new Date(),decidedByUserId:staff.id}}),/Active owner required/);
 await prisma.purchasePlan.update({where:{id:plan.id},data:{status:'approved',decidedAt:new Date(),decidedByUserId:owner.id}});
 assert.equal(Number((await prisma.batch.findUniqueOrThrow({where:{id:b2.id}})).remainingQty),34);
});
