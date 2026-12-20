# Muat awal tahan sinyal lemah (20 Des 2026)

## Gejala
Di sinyal lemah, daftar toko kosong/sebagian dan Total Revenue hanya berisi penjualan luar rute, sehingga Sales
tidak bisa memilih toko saat input kontrol. Lanjutan dari CHANGES-muat-awal-offline.md (yang hanya menutup kasus
"salinan lokal lengkap lalu sinyal hilang").

## Penyebab (dari kode)
1. Gerbang `keputusanMuatAwal` selalu "terima" bila salinan lokal kosong (HP baru, data dihapus, login pertama),
   walau hasil server 0 -> app dianggap selesai memuat dengan toko kosong.
2. Daftar toko/kontrol dibangun HANYA dari data yang sudah tiba; hasil parsial (>=80% salinan lama) menimpa state dan
   IndexedDB, jadi salinan lokal bisa menyusut berulang.
3. Label "Memuat data" mati setelah 2,5 dtk tanpa event -> angka parsial tampak final.
4. Hidrasi IndexedDB (`setDB(saved)`) menimpa seluruh state, termasuk tabel yang sudah diisi dari server.

## Perubahan
- `lib/syncStatus.js` `keputusanMuatAwal`: salinan lokal kosong + hasil 0 -> TAHAN sampai koneksi stabil 45 dtk.
  Begitu ada data tiba -> terima.
- `lib/muatAwal.js` (baru, fungsi murni): `seedPeta`, `pangkasPeta`, `bolehPangkas`, `idTerlindung`.
- `hooks/useDB.js` (toko & kontrol tahun berjalan):
  - Peta data di-SEED dari salinan lokal; data server menimpa/melengkapi. Daftar toko tidak lagi menyusut karena
    hasil parsial.
  - Item seed yang tak pernah dikonfirmasi server DIPANGKAS hanya bila: terhubung stabil >=45 dtk, aliran data diam
    >=20 dtk, server sudah mengirim >=80% dari jumlah seed, DAN item itu tidak sedang menunggu di antrean kirim.
    Cek tiap 15 dtk sampai tidak ada seed tersisa.
  - Pemuatan dari server menunggu hidrasi IndexedDB selesai (maks 20 dtk).
  - Hidrasi IndexedDB tidak menimpa tabel yang sudah diisi dari server.
  - Gerbang kontrol membandingkan jumlah tahun yang sama, dan hanya menghitung data dari server (bukan seed).
  - Muat awal ditahan saat terhubung -> `dataStillSyncing` tetap true (banner "Masih menerima data..." tampil).
  - Selama muat awal, jeda tenang untuk menyatakan "selesai memuat" 10 dtk (sebelumnya 2,5 dtk).
- `TabKontrol.jsx` (Tambah Kontrol): peringatan merah bila daftar toko di perangkat kosong; peringatan oranye
  bila data masih dimuat (menyebut jumlah toko sejauh ini).
- Tes: `tests/muat-awal-sinyal-lemah.test.mjs` (baru), `tests/muat-awal.test.mjs` (satu tes diperbarui).

## Batas (belum diuji di perangkat)
- Unduhan penuh toko + kontrol tahun berjalan tetap terjadi tiap buka aplikasi. Perbaikan ini mencegah hasil
  parsial merusak salinan lokal dan memberi penanda jelas, tapi TIDAK mempercepat unduhan. Solusi tuntas:
  sinkron inkremental (`updatedAt` terindeks + `.indexOn` di Rules + migrasi), dirancang terpisah.
- Pada instalasi pertama di sinyal sangat lemah, toko tetap harus terunduh dulu; yang berubah: ada penanda jelas
  dan salinan yang sudah tiba tidak hilang lagi.
- Toko yang dihapus di server saat HP offline baru hilang dari HP setelah pemangkasan (koneksi stabil >=45 dtk).
- Build `vite` tidak bisa dijalankan di sandbox; hanya tes unit + cek sintaks.
