# Produk rusak: dibayar atau tidak

Entri Kontrol punya satu pilihan baru, **penanggung produk rusak**, yang hanya bisa ditetapkan Admin/Manajer (pola sama dengan tag lokasi).

| Pilihan | Akibat |
|---|---|
| Tidak dibayar (bawaan) | Hanya jumlah rusak yang dicatat. Tidak ada piutang, tidak ada jurnal. Sama persis dengan perilaku sebelumnya. |
| Dibayar toko | Piutang kategori *Piutang Toko/Konsinyasi*. Jurnal: Dr 1102 / Kr 4103. |
| Dibayar sales | Piutang kategori *Piutang Karyawan*, pihaknya nama Sales Pelapor. Jurnal: Dr 1103 / Kr 4103. |

Nilai tagihan = pcs rusak × harga produk, dihitung ulang setiap kali entri disimpan/disetujui.

## Siapa yang bisa apa
- **Admin/Manajer**: memilih di form Kontrol (kotak merah muncul bila ada produk rusak). Boleh mengubah kapan saja selama periode belum ditutup buku.
- **Sales**: hanya mengisi jumlah rusak. Bila Admin sudah menetapkan, Sales melihat keterangannya (baca saja). Pilihan tidak ikut terkirim dari perangkat Sales.
- **Server**: Rules v30 menolak Sales menetapkan/mengubah/mengosongkan `rusakTanggungan` dan `rusakPiutangId`.

## Alur data
- `rusakTanggungan`: `tidak` | `toko` | `sales` (kosong dianggap `tidak`).
- `rusakPiutangId`: id piutang (`HPR-<idKontrol>`), diisi otomatis.
- Piutang dibuat/diubah/dihapus oleh `syncPiutangRusak`, dipanggil di titik yang sama dengan `syncPiutangSetoran` (hanya perangkat Admin/Manajer).
- Jurnal ikut jurnal Kontrol (`sumberTipe: "kontrol"`), jadi di-void dan diposting ulang otomatis saat entri diedit. Tidak perlu `sumberTipe` baru di Rules.
- Bila piutang sudah dicicil: tidak dihapus, pihak/kategori tidak berubah, hanya nominal yang disesuaikan.

## File
- Baru: `src/lib/rusakTanggungan.js`, `tests/rusak-tanggungan.test.mjs`, `tests/rules-rusak-tanggungan.test.mjs`
- Diubah: `src/features/kontrol/TabKontrol.jsx`, `src/lib/akuntansiHelpers.js` (`bangunBarisJurnalKontrol`)
- Rules: `firebase-rules/database_rules_v30_rusak_tanggungan.json`

## Yang perlu dilakukan
1. Publikasikan Rules terbaru di Firebase Console (sebelum atau bersamaan dengan rilis aplikasi).
2. Deploy aplikasi. Entri lama tidak berubah karena bawaannya "tidak dibayar".

## Batasan yang sengaja tidak diubah
- Stok toko tetap diambil dari Stok Awal yang diketik sales pada kunjungan berikutnya, jadi pcs rusak tidak mengurangi stok sistem dan tidak ada jurnal persediaan untuk barang rusak. Bila ingin barang rusak yang tidak dibayar dibukukan sebagai beban/penyusutan persediaan, itu perlu keputusan akuntansi tersendiri.
- Harga yang dipakai adalah harga produk saat entri disimpan ulang, sama seperti estimasi piutang setoran yang sudah ada.
