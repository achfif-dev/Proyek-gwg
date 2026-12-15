# HPP rahasia — Harga Modal/HPP tidak lagi bisa dibaca Sales

**Masalah**: `hargaModal` disimpan di `produk/{id}`, dan Rules mengizinkan Sales membaca `produk`. Akibatnya HPP ikut
terunduh ke perangkat Sales (terlihat lewat DevTools / cache IndexedDB) walau tidak ditampilkan di layar.

**Solusi**: HPP dipindah ke path sendiri `produkHpp/{produkId}` (angka) yang hanya bisa dibaca & ditulis Admin/Manajer.

| Lapisan | Perubahan |
|---|---|
| Rules (`database_rules_v25_hpp_rahasia.json` / `database.rules.template.json`) | Node `produkHpp` (baca/tulis Admin & Manajer). `produk/$id/hargaModal` diberi `.validate: false` — HPP tidak bisa lagi tertulis di record produk. |
| `src/lib/hppRahasia.js` (baru) | Logika murni: pisah/gabung HPP, migrasi, pecah snapshot backup. |
| `src/hooks/useDB.js` | Listener `produkHpp` hanya dipasang untuk Admin/Manajer. `addRecord/updateRecord/deleteRecord/save("produk")` menulis HPP ke `produkHpp`. `db` yang keluar dari hook menggabungkan `produkHpp` → `produk[i].hargaModal`, jadi semua tab Admin/Manajer **tidak berubah**. Migrasi otomatis satu kali. |
| `src/lib/backupRestore.js` | Snapshot menyertakan `produkHpp`; restore (termasuk backup format lama) memecah HPP ke `produkHpp`; Reset ikut menghapusnya. |
| `tests/hpp-rahasia.test.mjs` | 10 tes (rules + pemisahan data). |

## Urutan deploy (penting)
1. **Publikasikan Rules v25** di Firebase Console (Proyek-gwg: `database_rules_v25_hpp_rahasia.json`; ConsiQ: buat dari `database.rules.template.json` lewat menu Salin Rules).
2. **Deploy aplikasi** versi ini.
3. **Admin/Manajer membuka aplikasi sekali** (online). Migrasi berjalan otomatis: `hargaModal` dipindah ke `produkHpp` dan dihapus dari `produk` dalam satu update atomik. Sebelum langkah ini, HPP lama masih terbaca Sales.
4. Perangkat/APK lama milik Admin yang belum diperbarui akan **ditolak** saat menyimpan produk (rules menolak `hargaModal` di `produk`) — perbarui dulu.

## Batasan
- Cache lama di perangkat Sales (IndexedDB) hilang sendiri begitu Sales online dan memuat `produk` baru dari server.
- Backup cloud lama di `_backups` (hanya Admin/Manajer yang bisa membaca) masih memuat HPP di dalam produk; ini aman dan tetap bisa direstore.
