# Pengujian database MVP 9

Pengujian lokal terpisah dengan embedded PostgreSQL, Node 24 dan Prisma 7.10.1. Docker Desktop Windows belum diuji.
- Prisma format/validate dan generate: lulus.
- Migration pada 2 database baru (_demo dan _test): lulus.
- Seed data simulasi dan Prisma counts: lulus; User 2, Flock 2, Supplier 1, Item 3, Batch 3, StockMovement 4, FeedRule 5, AnalysisRun 0, PurchasePlan 0.
- 7 tes: lulus. Penerimaan stok, FEFO, stok nonnegatif dan mutasi multi-batch atomik, request ganda, overlap feed rule, expiry dan direct balance edit, owner-only approval tanpa stock mutation.
- API, AI, authentication, concurrency stress test, setup Docker Windows belum diuji. Tidak menyatakan aplikasi selesai.
