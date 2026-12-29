# FarmStock AI: database MVP 9 tabel

Basis patch: branch `feature/backend`, commit remote `db6901972dddbbbfebe99042649154488d86bfb5`. PR #1 (17 tabel) belum di-merge saat patch dibuat; jangan menggabungkan keduanya. Patch dibuat pada workspace terpisah, bukan di laptop.
Gunakan Node.js 24, Git, Docker Desktop. Pertahankan versi Prisma 7.10.1 dari lockfile.

## 1. Branch baru dari backend tim
Gunakan CMD dari root repository Lomba_GDOC. Simpan pekerjaan lokal terlebih dahulu; pastikan `git status` bersih. Jangan menghapus branch/volume lama.
```cmd
git fetch origin
git switch -c feat/database-mvp9 --no-track origin/feature/backend
git apply --index --check "%USERPROFILE%\Downloads\FarmStock_AI_MVP9.patch"
git apply --index "%USERPROFILE%\Downloads\FarmStock_AI_MVP9.patch"
git status
```
Jika check gagal, berhenti; jangan memaksa patch pada branch berbeda. Jika branch sudah ada, jangan jalankan -c ulang.

## 2. Konfigurasi
Database baru: `farmstock_mvp9_demo`, port host 5433, project Docker `farmstock-mvp9`, volume mvp9_pgdata. Database lama farmstock_demo di 5432 tidak disentuh.
Buat `backend/.env` dari `.env.example` dengan password baru (huruf/angka acak). Jika file sudah ada, backup aman di luar repo dahulu dan ganti konfigurasi URL; jangan menimpa kredensial proyek lain. Jangan commit .env.
```env
DATABASE_URL="postgresql://farmstock:PASSWORD_DB_BARU@127.0.0.1:5433/farmstock_mvp9_demo?schema=public"
POSTGRES_PASSWORD=PASSWORD_DB_BARU
DEMO_SEED=true
DEMO_OWNER_PASSWORD=PASSWORD_OWNER_BARU
DEMO_OPERATOR_PASSWORD=PASSWORD_STAFF_BARU
NODE_ENV=development
```
Ganti seluruh placeholder; password database harus sama di kedua baris, password demo berbeda dan masing-masing minimal 12 karakter, maks. 72 byte. Gunakan URL encoding jika password database memiliki karakter khusus.

## 3. Jalankan
Dari root repo:
```cmd
docker compose --env-file backend/.env up -d
docker compose --env-file backend/.env ps
```
Tunggu healthy. Lanjut:
```cmd
cd backend
npm ci
npm run db:validate
npm run db:migrate
npm run db:generate
npm run db:seed
npm run db:check
npm run db:studio
```
Seed hanya di database demo kosong; jangan seed ulang. Buka URL Studio di terminal. Cek 9 model: User, Flock, Supplier, Item, Batch, StockMovement, FeedRule, AnalysisRun, PurchasePlan. Dua model AI kosong sebelum implementasi API. Data dummy berisi nilai simulasi, bukan acuan pakan nyata. Setelah seed, ubah DEMO_SEED=false.
Docker tidak diuji di laptop; postgres terpisah diuji di workspace. Jika port host 5433 terpakai, gunakan port kosong lain dan samakan URL.

## 4. Push setelah tim menyetujui
```cmd
cd ..
git status
git diff --cached --stat
git commit -m "feat: simplify FarmStock AI database to 9 tables"
git push -u origin feat/database-mvp9
```
Buat PR baru dengan base feature/backend dan compare feat/database-mvp9. Setelah lulus review, tutup PR #1 sebagai superseded (bukan merge). Pertahankan branch feat/database-init sebagai arsip sampai versi baru diverifikasi. Tidak perlu menghapus repo, volume, atau migration lama secara manual.

## Tes terpisah opsional
Buat DB farmstock_mvp9_test via psql di container baru (bukan farmstock_demo). Atur DATABASE_URL sementara menuju database test. Jalankan db:migrate lalu db:test. Tes menambahkan fixtures; jangan jalankan pada demo.
```cmd
docker compose --env-file backend/.env exec db psql -U farmstock -d farmstock_mvp9_demo -c "CREATE DATABASE farmstock_mvp9_test;"
cd backend
set DATABASE_URL=postgresql://farmstock:PASSWORD_DB_BARU@127.0.0.1:5433/farmstock_mvp9_test?schema=public
npm run db:migrate
npm run db:test
set DATABASE_URL=
```
Ganti placeholder password database. Perintah CREATE DATABASE hanya sekali. Jangan jalankan db:seed pada test DB.
