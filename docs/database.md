# Database contract FarmStock AI
**PostgreSQL 16 + Prisma ORM 7.10.1 | 17 tabel domain**

## Tabel dan tanggung jawab

| Tabel PG | Model Prisma | Fungsi |
|---|---|---|
| farms | Farm | Pengaturan satu peternakan, timezone, revision |
| users | User | Akun dan role OWNER/OPERATOR |
| sessions | Session | Hash token sesi, expiry, revoke |
| flocks | Flock | Kelompok ayam, tanggal tetas, populasi aktif |
| items | Item | Master barang, unit, kategori, batas min. stok |
| feed_rules | FeedRule | Parameter konsumsi input pengguna per kelompok/rentang usia |
| batches | Batch | Lot persediaan, expiry, status held, saldo cache |
| movement_requests | MovementRequest | Kunci idempotensi per farm dan hasil alokasi |
| stock_movements | StockMovement | Ledger masuk, keluar, koreksi, disposal; sumber saldo |
| usage_day_checks | UsageDayCheck | Konfirmasi hari pemakaian lengkap |
| suppliers | Supplier | Data pemasok |
| supplier_offers | SupplierOffer | Kemasan, harga IDR dan lead time |
| analysis_runs | AnalysisRun | Snapshot analisis, hasil proyeksi, status dan versi data |
| agent_tool_logs | AgentToolLog | Bukti pemanggilan tool nyata, bukan chain-of-thought |
| purchase_plans | PurchasePlan | Draf restock, snapshot penawaran, status |
| plan_decisions | PlanDecision | Keputusan manusia approve/reject/cancel/close |
| audit_logs | AuditLog | Jejak aksi penting, append-only |

## ERD ringkas

```mermaid
erDiagram
  FARMS ||--o{ USERS : has
  USERS ||--o{ SESSIONS : login
  FARMS ||--o{ FLOCKS : has
  FARMS ||--o{ ITEMS : holds
  FLOCKS ||--o{ FEED_RULES : uses
  ITEMS ||--o{ FEED_RULES : parameters
  ITEMS ||--o{ BATCHES : lots
  BATCHES ||--o{ STOCK_MOVEMENTS : records
  FLOCKS o|--o{ STOCK_MOVEMENTS : consumes
  USERS ||--o{ STOCK_MOVEMENTS : actor
  FARMS ||--o{ MOVEMENT_REQUESTS : request
  MOVEMENT_REQUESTS ||--o{ STOCK_MOVEMENTS : allocates
  ITEMS ||--o{ USAGE_DAY_CHECKS : confirms
  FARMS ||--o{ SUPPLIERS : knows
  SUPPLIERS ||--o{ SUPPLIER_OFFERS : offers
  ITEMS ||--o{ SUPPLIER_OFFERS : priced
  ITEMS ||--o{ ANALYSIS_RUNS : analyzed
  ANALYSIS_RUNS ||--o{ AGENT_TOOL_LOGS : evidence
  ANALYSIS_RUNS ||--o{ PURCHASE_PLANS : proposes
  SUPPLIER_OFFERS ||--o{ PURCHASE_PLANS : quote
  PURCHASE_PLANS ||--o{ PLAN_DECISIONS : reviews
  USERS ||--o{ PLAN_DECISIONS : decides
  FARMS ||--o{ AUDIT_LOGS : records
```

## Kontrak yang harus diikuti backend (supaya tidak konflik dengan trigger DB)

**1. Login dan otorisasi**:
- Prisma `prisma.user`, lookup email lowercase+trim, bcrypt.compare. Password yang ditulis harus hash bcrypt, bukan plaintext.
- API membuat sendiri opaque token 32 byte acak dari crypto.randomBytes. Simpan hash SHA-256 token ke sessions, gunakan cookie HttpOnly, Secure di HTTPS, SameSite & CSRF/Origin guard. Jangan kirim passwordHash/tokenHash ke FE atau agent. Pemeriksaan sesi aktif, expiry/revocation, user aktif, role, dan farm scope ada pada middleware di Express; DB trigger bukan pengganti login.
- Hanya OWNER boleh approve; semua operasi hanya melalui role guard. Seed bukan auth controller.

**2. Transaksi persediaan**:
- Buat batch baru dengan saldo 0; seluruh saldo datang dari insert StockMovement. Jangan update balanceQty manual, jangan increment lagi lewat Prisma, dan jangan menghapus ledger. Trigger fs_post_movement akan menambah/mengurangi saldo, menaikkan farm revision, invalidasi draf pending, menghapus konfirmasi hari jika OUT pakan berubah, serta membuat audit transaksi.
- Setiap request dalam satu interactive transaction. Pertama lock row farms dengan parameterized `SELECT id FROM farms WHERE id = $1::uuid FOR UPDATE`; di Prisma gunakan tagged template `tx.$queryRaw`. Selalu ambil lock farm **sebelum** menulis row domain agar konkurensi teratur; service menangani retry deadlock/serialization secara terbatas. Selanjutnya cek farm+requestKey pada movement_requests. Jika ada dan payload hash sama, return hasil lama. Jika payload berbeda, 409. Jika belum ada, insert request dengan SHA256 payload canonical yang tervalidasi, buat movement per batch berurutan FEFO, lalu update resultJson. Tidak boleh memakai satu requestKey untuk dua batch movement berbeda dalam batch yang sama (unique farm/request/batch).
- Stok masuk bertipe IN; OUT adalah penggunaan; ADJUST_IN/ADJUST_OUT/DISPOSAL wajib alasan. Koreksi butuh verifikasi hak akses dan tidak boleh mengubah ledger lama. OUT pakan wajib flock yang sesuai. Backend menerapkan split FEFO, tanggal penerimaan dan validasi item aktif; DB memeriksa urutan lot ketika OUT.
- DB menerapkan kebijakan konservatif: OUT tidak boleh memilih batch kedaluwarsa pada tanggal operasional maupun tanggal sekarang, termasuk entri backdate. Operasi audit historis/koreksi di luar kasus ini perlu desain khusus; gunakan transaksi koreksi yang benar, bukan ubah ledger.
- Semua tanggal operasional WIB (Asia/Jakarta); DATE di Prisma dikirim Date ISO UTC midnight; timestamp UTC. Decimal serialize ke string, BigInt revision juga string. Gunakan Decimal Prisma, bukan JS float untuk rupiah/qty.
- Data master yang sudah memiliki riwayat dinonaktifkan, bukan dihapus. Data konsisten: kategori pakan baseUnit kg; batch expiry wajib bila item menandai expiryRequired; interval feed rule aktif tidak overlap untuk flock + item.
- Untuk dashboard gunakan view v_item_stock via `$queryRaw` parameterized atau hitung dari Prisma batch; v_batch_reconciliation wajib cocok. View tidak ditulis; physical meliputi held/expired, held dan expired bisa saling overlap sehingga jangan dijumlahkan mentah.

**3. AI, draft dan approval**:
- Backend menyimpan analisis RUNNING dengan farm revision dan tanggal hari analisis. Update status setelah tool nyata selesai: READY/NO_REORDER/NEEDS_CONFIRMATION/FAILED; simpan evidence dan snapshot. Final run tidak boleh diedit. Gemini tak boleh diberi koneksi tulis DB. Service deterministik menghitung forecast, gap, paket dan harga. Log hanya tool args dan ringkasan output yang dibutuhkan, jangan memuat rahasia.
- Rencana baru PENDING_APPROVAL harus berasal dari READY pada revision dan tanggal sekarang. 1 rencana PENDING_APPROVAL/APPROVED per item dan per run. Jika perlu mengganti supplier, buat analisis baru sesuai penawaran; bukan memodifikasi harga snapshot sembarangan.
- Nilai total dihitung backend; constraint SQL memastikan requestedPacks × priceSnapshot = totalIdr. Kuantitas harus >0; penyimpangan pack memerlukan alasan. Edit jumlah harus menghitung ulang forecast/gap, tolak approval jika gap pasca kedatangan tersisa atau risiko sebelum kedatangan belum ditinjau manusia. **Pengecekan angka forecast/gap dan kelengkapan evidence belum dilakukan oleh DB** karena merupakan logika service.
- Perubahan master/stock relevan menaikkan revision dan menandai pending plan STALE melalui trigger. Jangan menaikkan revision dua kali di backend. Jika hari sudah berganti, layanan baca/approve menandai plan STALE (lazy); DB menolak approve plan dengan tanggal lama. APPROVED tidak dijadikan STALE otomatis.
- Setelah verifikasi session OWNER, lock farm di awal transaction, periksa plan, fresh date/revision, supplier, snapshot, proyeksi dan gap. **Untuk approve/reject/cancel/close, insert PlanDecision** dengan snapshot dan alasan yang sesuai. Trigger fs_apply_decision mengubah status plan dan menulis audit. Jangan update status APPROVED/REJECTED/CANCELLED/CLOSED secara manual. Hanya PENDING_APPROVAL dapat diubah ke STALE langsung untuk evaluasi basi. Approval tidak mengubah stok atau memesan barang.
- Sebagian pengamanan scope referensi ada di trigger, namun semua query/aksi harus difilter berdasarkan authenticated farmId dan role. Aplikasi single-farm demo; bukan desain isolasi tenant siap produksi. Audit untuk perubahan master, analisis dan edit draf masih tanggung jawab backend.
- DB tidak mengetahui identitas HTTP actor sesungguhnya: role user pada record bukan autentikasi. Jangan memberi akses database langsung ke pengguna aplikasi.

**4. Perubahan migration**:
- Prisma ORM mengikuti versi 7.10.1 pada branch feature/backend. Koneksi CLI ada di prisma.config.ts; client dihasilkan ke generated/prisma/client.mts dan memerlukan adapter-pg. Gunakan Node 24 LTS. Constraint CHECK, partial unique index, trigger dan view ada dalam migration SQL tambahan; tidak dapat direpresentasikan penuh dalam schema.prisma. Jangan memakai `prisma db push` atau `migrate reset` sebagai alur kerja utama, karena constraint dan data bisa hilang. Buat migration baru dengan `prisma migrate dev --create-only --name ...` di database development terpisah, review SQL dan pengaruh trigger/view, lalu commit. Deploy dengan migrate deploy.
- DB layer adalah fondasi implementasi, bukan backend lengkap. Tim perlu menguji workflow API/FE, konkurensi request paralel, autentikasi, validasi forecast, dan integrasi nyata Gemini.
