import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.mts';

const url = process.env.DATABASE_URL;
const db = new URL(url);
if (process.env.NODE_ENV === 'production' || process.env.DEMO_SEED !== 'true' || db.pathname !== '/farmstock_mvp9_demo') throw new Error('Seed hanya untuk farmstock_mvp9_demo dengan DEMO_SEED=true.');
const ownerPw=process.env.DEMO_OWNER_PASSWORD, staffPw=process.env.DEMO_OPERATOR_PASSWORD;
if ([ownerPw,staffPw].some(p=>!p || p.length<12 || Buffer.byteLength(p)>72) || ownerPw===staffPw) throw new Error('Isi dua password demo berbeda, minimal 12 karakter dan maksimal 72 byte.');
const prisma = new PrismaClient({adapter:new PrismaPg({connectionString:url})});
const daysAgo=(n)=>{const date=new Date();date.setUTCDate(date.getUTCDate()-n);date.setUTCHours(0,0,0,0);return date};
const [ownerHash,staffHash]=await Promise.all([bcrypt.hash(ownerPw,10),bcrypt.hash(staffPw,10)]);
try {
  await prisma.$transaction(async tx=>{
    const models=['user','flock','supplier','item','batch','stockMovement','feedRule','analysisRun','purchasePlan'];
    if((await Promise.all(models.map(m=>tx[m].count()))).some(n=>n>0)) throw new Error('Database tidak kosong, seed dibatalkan.');
    const owner=await tx.user.create({data:{name:'Demo Owner',email:'owner@example.invalid',passwordHash:ownerHash,role:'owner'}});
    const staff=await tx.user.create({data:{name:'Demo Staff',email:'staff@example.invalid',passwordHash:staffHash,role:'staff'}});
    const broiler=await tx.flock.create({data:{name:'Kandang A',breedType:'broiler',population:2000,hatchDate:daysAgo(20)}});
    const layer=await tx.flock.create({data:{name:'Kandang B',breedType:'layer',population:3000,hatchDate:daysAgo(180)}});
    const supplier=await tx.supplier.create({data:{name:'Pemasok Demo',contact:'Kontak simulasi'}});
    const feed=await tx.item.create({data:{name:'Pakan broiler demo',category:'feed',unit:'kg',supplierId:supplier.id,minStockAlert:300,pricePerUnit:8000,leadTimeDays:2,expiryRequired:true}});
    const layerFeed=await tx.item.create({data:{name:'Pakan layer demo',category:'feed',unit:'kg',supplierId:supplier.id,minStockAlert:250,pricePerUnit:7800,leadTimeDays:2,expiryRequired:true}});
    await tx.item.create({data:{name:'Perlengkapan demo',category:'equipment',unit:'pcs',minStockAlert:5}});
    await tx.feedRule.createMany({data:[
      ...[[1,7,.025],[8,14,.05],[15,21,.08],[22,28,.12]].map(([from,to,qty])=>({flockId:broiler.id,itemId:feed.id,ageFromDays:from,ageToDays:to,kgPerBirdDay:qty,sourceNote:'SIMULASI - bukan standar pakan terverifikasi'})),
      {flockId:layer.id,itemId:layerFeed.id,ageFromDays:150,ageToDays:300,kgPerBirdDay:.115,sourceNote:'SIMULASI - bukan standar pakan terverifikasi'}]});
    for (const [i,item,qty] of [[1,feed,400],[2,feed,500],[3,layerFeed,700]]) {
      const b=await tx.batch.create({data:{itemId:item.id,batchCode:'DEMO-'+i,arrivalDate:daysAgo(3),expiryDate:daysAgo(-10-i)}});
      await tx.stockMovement.create({data:{batchId:b.id,userId:owner.id,type:'in',quantity:qty,requestKey:'receipt-demo-'+i}});
      if(i===1) await tx.stockMovement.create({data:{batchId:b.id,userId:staff.id,flockId:broiler.id,type:'out',quantity:100,requestKey:'usage-demo-1'}});
    }
  });
  console.log('Seed demo 9 tabel berhasil.');
} finally {await prisma.$disconnect();}
