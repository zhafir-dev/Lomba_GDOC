// Prevent accidental deployment against the old demo database.
require('dotenv/config');
const {spawnSync}=require('node:child_process');
const url=process.env.DATABASE_URL?new URL(process.env.DATABASE_URL):null;
if(!url || !['/farmstock_mvp9_demo','/farmstock_mvp9_test'].includes(url.pathname)) {
  throw new Error('Migrasi dibatalkan: gunakan database terpisah farmstock_mvp9_demo atau farmstock_mvp9_test.');
}
const r=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{stdio:'inherit',env:process.env});
if(r.error)throw r.error;
process.exitCode=r.status??1;
