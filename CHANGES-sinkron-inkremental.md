# Sinkron inkremental (toko & kontrol)

Default **mati**. Data record tidak berubah; hanya ada indeks baru `gwg_data/shared/_ubah/`.

## Menyalakan untuk satu klien (urutan wajib)
1. Unggah semua file perubahan ke GitHub.
2. Pasang Firebase Rules terbaru (`database_rules_v34_sinkron_delta.json`) di project klien.
3. Tambahkan `VITE_SINKRON_DELTA=1` ke secret/variabel build GWG (diteruskan oleh ketiga workflow build), lalu deploy ulang web dan build ulang APK.
4. Semua HP klien harus memakai build baru.

## Uji sebelum dipakai sales (2 HP, satu project uji)
- Tambah, ubah, dan **hapus** toko di HP A → buka ulang HP B.
- Sama untuk kontrol.
- Input di HP A saat offline, sambungkan, lalu buka HP B.
- Login Sales: input kontrol tidak boleh ditolak.
- APK: input offline, tutup aplikasi, biarkan terkirim di latar belakang (memakai PATCH, belum diuji di perangkat).
- Restore / reset / arsip tahun → HP lain ikut berubah.

## Batasan
- Edit manual di Firebase Console tidak menulis penanda; baru terlihat saat unduh penuh (tiap 7 hari).
- Jurnal dan tabel kecil masih diunduh seperti biasa.

Kembali ke perilaku lama: kosongkan `VITE_SINKRON_DELTA` dan deploy ulang.
