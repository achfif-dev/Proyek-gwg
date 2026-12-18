# Izin per Sales: menentukan produk rusak dibayar (Rules v31)

Sebelumnya hanya Admin/Manajer yang bisa memilih apakah produk rusak dibayar toko/sales (lihat `CHANGES-rusak-tanggungan.md`). Sekarang Admin/Manajer bisa **memberi izin per Sales** di tab Pengguna, sama seperti izin lain (tambah toko, ubah nama toko, dst.).

## Cara pakai
1. Tab **Pengguna → Edit** akun Sales → centang **Boleh menentukan produk rusak dibayar (toko atau sales)**.
2. Di form Kontrol, Sales yang berizin melihat pilihan *Tidak dibayar / Dibayar toko / Dibayar sales* bila ada pcs rusak.
3. Pilihan Sales hanyalah **pengajuan**. Entri masuk **banner persetujuan** (tab Kontrol dan ikon header) dengan chip merah "Produk rusak N pcs · nilai · pihak" dan catatan di "Perlu dicek".
4. Piutang (`HPR-<idKontrol>`) dan jurnal baru tercatat saat Admin/Manajer menekan **Setujui** (alur yang sama seperti sebelumnya).

## Aturan keamanan
- Entri yang berisi pcs rusak dengan pilihan dibayar **tidak ikut persetujuan otomatis 24 jam** dan **tidak lolos lewat "tanpa persetujuan"** milik Sales: selalu berstatus *menunggu* sampai ditinjau manual.
- Sales hanya bisa mengubah pilihan pada entri baru atau yang masih *menunggu*. Entri yang sudah berlaku hanya bisa diubah Admin/Manajer.
- Sales tidak pernah menulis `rusakPiutangId`; piutang dan jurnal tetap hanya dibuat perangkat Admin/Manajer.
- Tanpa izin, perilaku lama tidak berubah (Sales hanya mengisi jumlah rusak).

## File
- Baru: tes tambahan di `rules-rusak-tanggungan.test.mjs` dan `rusak-tanggungan.test.mjs`
- Diubah: `src/features/pengguna/TabPengguna.jsx`, `src/features/kontrol/TabKontrol.jsx`, `src/App.jsx`, `src/lib/rusakTanggungan.js` (`rusakButuhTinjauan`), `src/lib/editKontrolSales.js`, `src/lib/dataHelpers.js` (`hitungPengajuanSales.rusak`)
- Rules: `firebase-rules/database_rules_v31_izin_rusak_sales.json` (field `pengguna/$id/bolehTentukanRusak` dan aturan `kontrol/$tahun/$id`)

## Yang perlu dilakukan
1. **Publikasikan Rules terbaru dulu** di Firebase Console, baru deploy aplikasi. Tanpa Rules baru, pengajuan Sales berizin ditolak server.
2. Aktifkan izin hanya untuk Sales yang dipercaya.

## Batasan yang sengaja tidak diubah
- Admin/Manajer belum bisa mengganti pilihan langsung dari kartu pengajuan di banner; ubah lewat Edit setelah Setujui, atau Tolak.

## Perbaikan: persetujuan otomatis 24 jam
Sebelumnya hanya jurnal yang diproses, sehingga entri yang disetujui otomatis bisa punya jurnal tanpa piutang setoran/rusak pasangannya, dan tagihan lama tidak mengurangi piutang. Sekarang entri yang disetujui otomatis diberi `tindakLanjut: true`, lalu efek `tindakLanjut` (perangkat Admin/Manajer, satu entri per putaran dengan data terbaru) memanggil `syncJurnalKontrol`, `syncPiutangSetoran`, `syncPiutangRusak`, dan `sinkronTagihanLama`, sama seperti persetujuan manual. Dipilih lewat efek itu, bukan panggilan langsung di loop, karena saldo piutang di loop basi dan alokasi tagihan lama bisa dobel untuk toko yang sama.
