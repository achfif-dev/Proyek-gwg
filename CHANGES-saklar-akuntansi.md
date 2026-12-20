# Saklar Akuntansi (20 Des 2026)

## Masalah
Jurnal akuntansi diposting otomatis oleh Kontrol (disetujui), Tagih piutang, dan Cairkan Bagi Hasil
walau Neraca lengkap tidak pernah dipakai -> jurnal setengah-jadi tanpa saldo pembuka, Kas hanya berisi
pelunasan Tagih, dan saldo akun Piutang di jurnal tidak sama dengan sisa di Hutang/Piutang.

## Perubahan
- Pengaturan baru `pengaturan/akuntansi` = { mulai: "YYYY-MM-DD" }. Kosong/tidak ada = MATI (bawaan GWG & ConsiQ).
- MATI: `postJurnal` tidak memposting (return null), `voidJurnal` tidak membalik jurnal lama, Tagih
  piutang hanya mengubah `terbayar` + `riwayatBayar` (tanpa Kas), Cairkan Bagi Hasil hanya mengisi
  `distribusiLog` (tanpa Kas), dan tab Ringkasan Rasio, Kas Opname, Amortisasi, Laporan Neraca,
  Tutup Buku, Jurnal Pembuka di Neraca disembunyikan. Hutang/Piutang, Stock Opname, Gudang Pusat tetap tampil.
- HIDUP: hanya transaksi bertanggal >= `mulai` yang dijurnal; isi Jurnal Pembuka di tanggal yang sama.
- UI: Pengguna -> kartu "Akuntansi (jurnal & Neraca lengkap)" (Admin) untuk mengaktifkan/mematikan.

## Catatan
- Jurnal 2026 yang sudah ada di GWG DIBIARKAN (keputusan pemilik); tidak dihapus dan tidak dibalik.
- Rules: `pengaturan` tidak membatasi id selain lokasi/foto, jadi TIDAK perlu Rules baru (hanya Admin yang bisa menulis).
- Pengaturan belum termuat dianggap MATI (arah aman).

## File
BARU src/lib/akuntansiAktif.js, tests/akuntansi-aktif.test.mjs
UBAH src/hooks/useDB.js, src/features/bagihasil/{NeracaKeuangan,TabBagiHasil}.jsx, src/features/pengguna/TabPengguna.jsx
