# Sales bisa memegang beberapa wilayah

## Cara pakai
1. **Publikasikan dulu** `firebase-rules/database_rules_v24_multi_wilayah_sales.json` di Firebase Console.
2. Deploy aplikasi, lalu pastikan semua perangkat (termasuk Admin) memakai versi baru.
3. Tab **Pengguna → Edit** → centang satu atau beberapa wilayah pada **Wilayah Tugas** → Update.

Sebelum v24 dipublikasikan, menyimpan lebih dari satu wilayah akan ditolak server. Satu wilayah tetap jalan seperti biasa.

## Data
- `pengguna/{id}/wilayahId` tetap diisi (wilayah pertama), supaya data lama dan aplikasi versi lama tetap jalan.
- `pengguna/{id}/wilayahIds` = `{ "<id>": true }`, hanya ada bila wilayahnya lebih dari satu. Hanya Admin yang bisa menyetel.
- Tidak perlu migrasi.

## Perilaku
- Tab Toko, Kontrol, Rekap, dan Dashboard hanya menampilkan wilayah tugas Sales (tabel, dropdown wilayah/rute, jumlah toko, ekspor).
- Sales dengan lebih dari satu wilayah bisa memfilter di antara wilayahnya sendiri.
- **Berubah:** Sales tanpa wilayah sekarang tidak melihat data apa pun (dulu Kontrol/Rekap/Dashboard menampilkan semua).
- Viewer tidak berubah di Kontrol/Rekap/Dashboard: tanpa wilayah = semua.
- Master Toko: checkbox pilih massal tidak lagi muncul untuk Sales (aksinya memang ditolak server).

## Batasan
- Pembatasan *baca* dilakukan di aplikasi; data semua wilayah tetap tersinkron ke perangkat. Rules membatasi *tulis*.
- "Gabung Wilayah" tidak memindahkan penugasan pengguna; cek tab Pengguna sesudahnya.

## Pengujian
`npm test` (termasuk `tests/rules-multi-wilayah-sales.test.mjs`). Belum diuji di Firebase sungguhan maupun perangkat asli, dan `vite build` belum dijalankan.
