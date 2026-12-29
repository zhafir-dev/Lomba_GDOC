// Read-only smoke test for the generated Prisma 7 Client in this CommonJS backend.
require('dotenv/config');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../generated/prisma/client.mts');

if (!process.env.DATABASE_URL) {
  throw new Error('Isi DATABASE_URL pada backend/.env.');
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  const [farms, items, batches, movements] = await Promise.all([
    prisma.farm.count(),
    prisma.item.count(),
    prisma.batch.count(),
    prisma.stockMovement.count(),
  ]);
  console.table({ farms, items, batches, movements });
  console.log('Koneksi Prisma Client 7 berhasil.');
}

main().catch((error) => {
  console.error('Koneksi gagal:', error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
