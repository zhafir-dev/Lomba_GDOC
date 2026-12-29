# FarmStock AI — Integrasi database dengan backend (Prisma 7)

Rancangan MVP menggunakan PostgreSQL 16, 17 tabel, migration dan seed yang sama persis dengan paket Prisma 6 yang sudah diuji; ORM mengikuti Prisma 7.10.1 pada branch feature/backend. Node 24 diperlukan (pada Windows user sudah memiliki v24). Express, cors, pg, dotenv, nodemon dan adapter-pg yang sudah disiapkan dipertahankan; hanya bcryptjs ditambahkan untuk seed. Generator modern Prisma menghasilkan .mts (ES module) yang dapat di-require dari CommonJS Node 24. File generated tidak di-commit. Konfigurasi `prisma7.config.ts` diganti nama `prisma.config.ts` agar CLI otomatis menemukannya. Tidak ada controller/API atau Gemini yang dibuat paket ini.

## A. Untuk laptop yang sudah berhasil setup database lama (Adli)

Tetap gunakan container PostgreSQL yang sudah berjalan dari folder unduhan FarmStock_AI_Database. Tidak perlu membuka container kedua pada port 5432. Jangan jalankan seed lagi. Dari folder repository Lomba_GDOC (root, bukan backend), jalankan di CMD:

```cmd
copy "%USERPROFILE%\Downloads\FarmStock_AI_Database\FarmStock_AI_Database\backend\.env" backend\.env
cd backend
npm ci
npm run db:validate
npm run db:migrate
npm run db:generate
npm run db:check
npm run db:studio
```

Jika .env sebelumnya sudah ada di repo lokal, jangan overwrite sebelum memeriksa pengaturannya. Password dan URL DB yang benar berasal dari file lama, jangan menyertakan nilai di repo atau tangkapan layar. Kalau Studio lama masih berjalan, tutup terminal Studio dengan Ctrl+C terlebih dahulu. Jangan menghapus Docker volume/database lama. Migration yang sama harus melaporkan **No pending migrations to apply**. db:check akan menampilkan hitungan farm, item, batch, stockMovement dari Client Prisma 7; seed awal adalah 1, 5, 8, 15.

## B. Untuk anggota tim yang baru setup (Windows)

1. Clone/pull branch yang telah memuat patch; pastikan Node 24 dan Docker Desktop aktif. Jika sudah punya database demo dari paket sebelumnya, ikuti langkah A.
2. Di root repo, jika belum ada backend/.env, jalankan `copy backend\.env.example backend\.env` (CMD).
3. Isi env lokal: DATABASE_URL, POSTGRES_PASSWORD (harus sama dengan bagian password koneksi URL), DEMO_SEED=true, DEMO_OWNER_PASSWORD dan DEMO_OPERATOR_PASSWORD (dua password berbeda, minimum 12 karakter, maksimum 72 byte). Contoh URL: `postgresql://farmstock:<password-yang-dibuat-sendiri>@127.0.0.1:5432/farmstock_demo?schema=public`. Ganti placeholder. Simpan hanya di .env.
4. Dari root repo, jalankan `docker compose --env-file backend/.env up -d`. Cek `docker compose --env-file backend/.env ps` hingga healthy. Kalau port 5432 telah dipakai database lain, sesuaikan host port pada compose dan DATABASE_URL. Jangan menghentikan project orang lain.
5. Dari folder backend, jalankan `npm ci`, `npm run db:validate`, `npm run db:migrate`, `npm run db:generate`, `npm run db:seed` (untuk database kosong saja), `npm run db:check`, `npm run db:studio`.
6. Buka URL yang dicetak Prisma Studio. Simpan data demo lokal masing-masing. Tidak ada data realtime sharing antar laptop.

## C. Akses database dari Express CommonJS (Node.js 24)

Gunakan satu instance PrismaClient untuk proses server; jangan membuat client baru setiap request. Contoh pola (bisa dibuat sebagai src/lib/prisma.cjs):

```js
require('dotenv/config');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../../generated/prisma/client.mts');

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });
module.exports = { prisma };
```

Jalankan dari backend agar dotenv membaca backend/.env. Sesuaikan relative path berdasarkan lokasi module. Pada route, impor prisma menggunakan require. Lihat `scripts/check-db.cjs` untuk smoke test yang sudah dibuat; perintah `npm run db:check` hanya membaca data. Node 24 mendukung require ES module dan TypeScript yang dihasilkan Prisma ini; package Express tetap CommonJS. Jangan mengubah format generated files secara manual.  Jaga auth, farm scoping, ledger, dan plan decision sesuai docs/database.md.

## D. Git workflow

Patch ditujukan pada branch integrasi yang dibuat dari feature/backend, bukan langsung main. Setelah review dan test lokal, commit patch dan push branch feat/database-init. Buka PR base feature/backend ← compare feat/database-init. Koordinasikan dengan pemilik branch feature/backend. Jangan commit .env, generated/prisma, node_modules, atau file dump data. Untuk pemakaian online nanti gunakan server DB terpisah dengan secret privat.

## E. Pengujian

Buat DB terpisah berakhiran _test, lakukan migrate melalui DATABASE_URL test, dan isi TEST_DATABASE_URL dengan URL test; jalankan npm run db:test. Jangan gunakan database development yang terisi. Test melakukan rollback fixture dan tidak menghapus database. Semua uji ini hanya memeriksa DB layer, bukan Express, Gemini, atau UI.
