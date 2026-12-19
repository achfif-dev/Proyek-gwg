# Lisensi (opsional), sembunyikan Super Admin, alarm toko terlewat

Diporting dari ConsiQ. Tiga fitur, bisa dipakai terpisah.

## 1. Alarm toko terlewat (hanya kode, tanpa perubahan Rules)
- `src/lib/tokoTerlewat.js`, `src/features/dashboard/TokoTerlewat.jsx`; kartu di Dashboard dan banner merah di tab lain untuk Admin/Manajer.
- Memakai siklus wilayah yang sama dengan Rekap (`computeSiklusSegmentsPerWilayah`). Rute dianggap dikerjakan bila sales mengontrol ≥50% toko rute itu yang belum selesai di siklus (`AMBANG_RUTE_DIKERJAKAN`, min 2 toko). Toko yang sudah dikontrol lebih awal di siklus (rute mana pun) tidak dihitung. Hilang sendiri setelah ada kontrol (termasuk Toko Tutup).

## 2. Super Admin disembunyikan dari pengguna lain (hanya kode)
- Tab Pengguna (tabel, hitungan, ekspor), daftar "Pengguna Terhubung", hitungan pengguna di Dashboard. Hanya tampilan; baris tetap ada di database.

## 3. Saklar lisensi (OPSIONAL, butuh Rules v32)
- Menu ☰ → Lisensi (Super Admin). Menulis `gwg_data/_license`. Tanpa node itu perilaku aplikasi tidak berubah.
- Penegakan di `firebase-rules/database_rules_v32_lisensi.json` (34 aturan tulis: 33 di bawah `shared` kecuali `presence`, ditambah `_config/analitikToko`, memuat syarat `batas > now`; Super Admin dikenali dari `_config/superAdminEmail` di database; v32 tidak menambah placeholder baru, tetap 2 baris seperti v31).
- Setelah batas lewat, non-Super-Admin jadi baca-saja lewat guard Viewer.
- Rules v32 TIDAK wajib dipublikasikan untuk fitur 1 dan 2.
