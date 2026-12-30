require('dotenv/config');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../generated/prisma/client.mts');
const prisma = new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
(async()=> {
  const names=['user','flock','supplier','item','batch','stockMovement','feedRule','analysisRun','purchasePlan'];
  const counts=await Promise.all(names.map(n=>prisma[n].count()));
  console.table(Object.fromEntries(names.map((n,i)=>[n,counts[i]])));
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>prisma.$disconnect());
