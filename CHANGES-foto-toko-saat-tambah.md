# Foto toko saat Tambah Toko

Input "Foto Toko (opsional)" ditambahkan di dua form Tambah Toko:
- Master Toko → Tambah Toko (TabToko.jsx)
- Tab Kontrol → Tambah Toko cepat (TabKontrol.jsx)

Alur foto SAMA dengan tombol "＋ Foto" di Master Toko: kompres di HP → antrean IndexedDB →
Cloudinary → token ditulis ke field `fotoToko` (useAntreanFoto di App.jsx). Tidak ada perubahan
Firebase Rules (v20 sudah mengizinkan).

Izin: Admin/Manajer selalu; Sales hanya jika `bolehFotoToko` aktif (Tab Pengguna). Tanpa izin,
input tidak tampil. Form Edit Toko tidak berubah (ganti foto tetap lewat kolom "Foto").

File: src/components/FotoKunjungan.jsx (FotoTokoBaruInput baru), src/features/toko/TabToko.jsx,
src/features/kontrol/TabKontrol.jsx (prop `bolehFotoToko`), src/App.jsx (teruskan prop).

# Izin Sales ubah nama toko (rules v21)

Flag baru `pengguna.bolehUbahNamaToko` (diset Admin di Tab Pengguna, hanya bermakna untuk Sales),
sama polanya dengan `bolehFotoToko`.
- firebase-rules/database_rules_v21_nama_toko_sales.json: Sales boleh menulis `toko/{id}/nama`
  hanya bila flag true DAN toko di wilayahnya; flag true hanya bisa disetel Admin; `nama` divalidasi
  string 1–200 karakter. WAJIB dipublikasikan ke Firebase sebelum fitur dipakai.
- TabToko: Sales berizin mendapat tombol Edit yang membuka modal "Ubah Nama Toko" (hanya menulis `nama`,
  cek duplikat nama+rute seperti Master Toko). Admin/Manajer tetap lewat Edit Toko.
- TabPengguna: checkbox izin; flag ikut terbawa saat pindah ID pengguna.
- Tes baru: tests/rules-nama-toko-sales.test.mjs.

# Hapus foto toko

Modal Foto Toko (Master Toko) punya tombol "Hapus Foto" (izin sama dengan ganti foto: Admin/Manajer,
atau Sales dengan `bolehFotoToko`). Menghapus = `fotoToko` di data toko di-null-kan (hapus field) dan foto
yang masih antre dibatalkan (`hapusAntreanFotoToko`). Upload yang sedang berjalan saat dihapus tidak lagi
menulis token (dicek ulang sebelum `tulis`). Tidak perlu rules baru. File di Cloudinary tidak terhapus
(upload unsigned tidak boleh menghapus) — hanya tidak ditampilkan lagi.

# Izin Sales pindah rute toko (rules v22)

Flag baru `pengguna.bolehPindahRuteToko` (diset Admin di Tab Pengguna, hanya untuk Sales).
- firebase-rules/database_rules_v22_pindah_rute_sales.json (turunan v21 — GANTIKAN v21 saat publish):
  Sales boleh menulis `toko/{id}/ruteId` hanya bila flag true, toko saat ini di wilayahnya, DAN rute tujuan
  ada serta berada di wilayahnya. `ruteId` divalidasi string 1–100 karakter. Flag true hanya bisa disetel Admin.
- TabToko: modal Sales jadi "Ubah Data Toko" — field nama muncul bila `bolehUbahNamaToko`, pilihan rute
  (hanya rute di wilayahnya) muncul bila `bolehPindahRuteToko`; hanya field yang berubah yang dikirim.
  Cek duplikat nama+rute tujuan dan konfirmasi sebelum memindah.
- TabPengguna: checkbox izin; ikut terbawa saat pindah ID pengguna. Tes: tests/rules-pindah-rute-sales.test.mjs.
