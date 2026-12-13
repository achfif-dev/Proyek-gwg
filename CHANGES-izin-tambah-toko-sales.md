# Izin Sales tambah toko — Tab Toko & Tab Kontrol (rules v23)

Flag baru `pengguna.bolehTambahToko` (diset Admin di Tab Pengguna, hanya bermakna untuk Sales).

## Masalah yang diperbaiki
Tombol "Tambah Toko" di Tab Kontrol sudah tampil untuk Sales, tetapi rules Firebase tidak punya aturan
membuat node `toko/{id}` untuk Sales (aturan Sales hanya untuk field toko yang SUDAH ada) — hasilnya
"GAGAL disimpan — tidak ada izin". Di Tab Toko tombolnya disembunyikan total untuk Sales.

## Perubahan
- firebase-rules/database_rules_v23_tambah_toko_sales.json (turunan v22 — GANTIKAN v22 saat publish):
  - `toko/$tokoId/.write`: Sales boleh MEMBUAT toko baru hanya bila flag true, punya `wilayahId`,
    toko belum ada (tidak bisa menimpa), `ruteId` ada dan rute itu di wilayah tugasnya, status awal
    `Aktif`/`Baru`, dan `dibuatOleh` = email sendiri. Validasi field (nama ≤200, stok angka ≥0, dst.) tetap berlaku.
  - `pengguna/$penggunaId/bolehTambahToko`: true hanya bisa disetel Admin (pola sama dengan flag lain).
- TabPengguna: checkbox "Boleh menambah toko baru"; ikut terbawa saat pindah ID / perbaikan ID.
- TabToko: tombol "Tambah Toko" tampil untuk Sales berizin. Modal untuk Sales: pilihan rute hanya di wilayahnya,
  status Aktif/Baru (tanpa Non-Aktif), produk + stok awal, catatan, foto (bila punya izin foto).
- TabKontrol: tombol "Tambah Toko" cepat tampil untuk Sales hanya bila berizin; status Non-Aktif disembunyikan untuk Sales.
- Toko baru mencatat `dibuatOleh` (email pembuat) supaya Admin tahu toko dibuat siapa.
- Setelah toko dibuat, Sales langsung bisa input Kontrol untuk toko itu (aturan kontrol sudah membatasi per wilayah).

## Tidak berubah
Izin tambah toko TIDAK membuka ubah nama/rute/hapus toko yang sudah ada (tetap lewat `bolehUbahNamaToko`,
`bolehPindahRuteToko`, atau Admin). Sales tetap hanya melihat toko di wilayahnya di UI.

## Cara pakai
1. Publish rules v23 di Firebase Console (Realtime Database → Rules) SEBELUM deploy aplikasi.
2. Tab Pengguna → edit akun Sales → centang "Boleh menambah toko baru" (pastikan Wilayah Tugas terisi).
3. Sales login ulang / refresh agar flag terbaca.

Tes: tests/rules-tambah-toko-sales.test.mjs (13 tes).
