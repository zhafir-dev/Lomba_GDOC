import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const { DATABASE_URL, DEMO_SEED, DEMO_OWNER_PASSWORD, DEMO_OPERATOR_PASSWORD, NODE_ENV } = process.env;
if (!DATABASE_URL || DEMO_SEED !== 'true' || NODE_ENV === 'production') {
  throw new Error('Seed hanya untuk database demo: isi DATABASE_URL dan DEMO_SEED=true, bukan production.');
}
for (const p of [DEMO_OWNER_PASSWORD, DEMO_OPERATOR_PASSWORD]) {
  if (!p || p.length < 12 || Buffer.byteLength(p, 'utf8') > 72 || p.startsWith('GANTI_')) {
    throw new Error('Isi kedua password demo sendiri (minimal 12 karakter, maksimal 72 byte UTF-8).');
  }
}
if (DEMO_OWNER_PASSWORD === DEMO_OPERATOR_PASSWORD) throw new Error('Gunakan password demo berbeda.');
const conn = new pg.Client({ connectionString: DATABASE_URL });
try {
  await conn.connect();
  const { rows: [db] } = await conn.query('SELECT current_database() AS name');
  if (!/(?:_demo|_test)$/.test(db.name)) throw new Error('Database seed harus bernama dengan akhiran _demo atau _test.');
  const owner = await bcrypt.hash(DEMO_OWNER_PASSWORD, 12);
  const operator = await bcrypt.hash(DEMO_OPERATOR_PASSWORD, 12);
  await conn.query('BEGIN');
  await conn.query("SELECT set_config('farmstock.demo_owner_hash',$1,true), set_config('farmstock.demo_operator_hash',$2,true)", [owner, operator]);
  await conn.query(await readFile(new URL('./seed.sql', import.meta.url), 'utf8'));
  await conn.query('COMMIT');
  console.log('Seed sukses. Akun: owner@farmstock.example dan operator@farmstock.example. Password dari .env lokal.');
  console.table((await conn.query('SELECT sku, physical_qty, eligible_qty, expired_qty, near_expiry_qty FROM v_item_stock ORDER BY sku')).rows);
} catch (err) {
  try { await conn.query('ROLLBACK'); } catch {}
  console.error('Seed gagal:', err.message);
  process.exitCode = 1;
} finally {
  await conn.end();
}
