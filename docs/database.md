# FarmStock AI MVP (9 tabel)

Asumsi: satu peternakan per instalasi; satu supplier aktif per item; satu unit dasar per item. PostgreSQL + Prisma 7.10.1. Tabel bawaan Prisma _prisma_migrations bukan tabel domain.

| Tabel | Fungsi | Relasi |
|---|---|---|
| users | Akun owner/staff; hash password | - |
| flocks | Kelompok broiler/layer, populasi aktif dan tanggal menetas | - |
| suppliers | Pemasok, kontak, status | - |
| items | Barang, unit dasar, harga per unit, lead time, min stock | supplier opsional |
| batches | Lot, tanggal masuk, kedaluwarsa, kuantitas | item |
| stock_movements | Riwayat mutasi yang tidak boleh diedit | batch, aktor user, flock opsional |
| feed_rules | Aturan kg per ekor per hari berdasarkan umur | flock, item |
| analysis_runs | Snapshot input, hasil perhitungan, log AI JSONB | user |
| purchase_plans | Rekomendasi, penyesuaian, harga snapshot, keputusan | analysis run, item, owner opsional |

## Aturan
- Detail atribut dan tipe data ada di prisma/schema.prisma; nama PascalCase model / camelCase atribut Prisma dipetakan ke snake_case database.
- initial_qty adalah akumulasi penerimaan (IN); remaining_qty adalah saldo aktual mutasi. Buat batch dengan saldo 0 lalu insert IN. Jangan mengupdate saldo langsung atau menghapus/mengedit stock movement. Koreksi/disposal memerlukan owner + alasan. Perhitungan saldo dipicu SQL setelah insert.
- Mutasi OUT mengikuti FEFO untuk batch available dan tidak expired (tanggal lokal Asia/Jakarta, expired setelah tanggal expiry_date) yang telah diterima saat movement_date. Koreksi dan disposal bukan pemakaian ternak. API perlu mengalokasikan kuantitas FEFO, mengunci dalam urutan konsisten dan memasukkan seluruh mutasi dalam satu transaksi. Database menolak duplikasi per request + batch; backend perlu memvalidasi payload dan mengembalikan hasil lama bila request diulang. Hindari backdating/future dates tanpa kebijakan yang jelas.
- feed_rules hanya berlaku untuk item feed dengan unit kg. Umur = tanggal analisis dikurangi hatch_date; populasi aktif × kg_per_bird_day; bedakan no data dari nol. Sum per flock; kebutuhan selama lead time dihitung untuk perubahan umur yang relevan. Seed simulasi tidak boleh digunakan sebagai saran real. Pemilik memverifikasi sumber sebelum penggunaan nyata.
- analysis_runs.input_snapshot menyimpan input stok, umur/populasi, aturan, harga/lead time serta tanggal analisis; ai_summary_log menyimpan hasil, log tool calling, reason code (mis. no_reorder / needs_confirmation) dan penjelasan. Jangan simpan token/kredensial.
- purchase_plans.supplier_snapshot menyimpan identitas pemasok, price_per_unit, unit, lead_time_days saat rekomendasi dibuat. estimated_cost harus dihitung deterministic di backend (adjusted_qty jika ada, selain itu suggested_qty) × harga snapshot. Sebelum approve: cek ulang stok layak, harga, supplier, umur/populasi dan lead time, lakukan transaksi; jika usang, minta analisis baru. Status pending/approved/rejected, owner saja memutuskan. Approval hanya rencana, bukan pembelian otomatis atau penambahan stok.
- SQL guard mencakup integrity rules dasar, FEFO, mutasi immutable, tumpang tindih feed rule dan owner decision. Auth/RBAC dari request, perlindungan session/token, input JSON, kontrol kondisi usang, validasi bisnis dan transaksi service, API REST, forecast, tool calling Gemini, UI, concurrency stress test, deployment belum dibuat. DB user harus dibatasi di produksi; role record bukan pengganti otorisasi API.
- Satu pemasok/item berarti tidak membandingkan beberapa penawaran. Riwayat penggunaan tidak otomatis membuktikan hari tanpa pemakaian; gunakan acuan terverifikasi dan konfirmasi data kurang.
