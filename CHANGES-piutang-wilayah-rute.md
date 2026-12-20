# Perbaikan Piutang: label, Sisa Piutang, wilayah/rute (20 Des 2026)

## Masalah
Rekap menampilkan "Piutang Baru" Rp 624.000 sedangkan Neraca → Hutang/Piutang menampilkan Rp 298.000.
Keduanya benar tetapi mengukur hal berbeda: Rekap = ARUS KOTOR dari baris kontrol (tidak pernah turun
saat dilunasi), Neraca = SISA (nominalAwal − terbayar). Pelunasan lewat tombol "Tagih" juga tidak terlihat
di Rekap, dan piutang manual tidak punya wilayah.

## Perubahan
1. Label "Piutang Baru" → "Piutang Timbul (kotor)" (Rekap, Tab Kontrol, ekspor).
2. Rekap: kartu baru "Sisa Piutang (belum lunas)" — cakupan sama dengan Ringkasan Uang, rumus:
   timbul − terbayar = sisa. Subjudul memecah pelunasan (lewat Tagihan Lama vs Tagih/Neraca) dan
   menandai piutang yang belum tercatat di Neraca. Hanya Admin/Manajer (Rules menolak baca untuk Sales).
3. Rekap: catatan terpisah untuk piutang manual Toko/Konsinyasi (tanpa kunjungan, semua periode).
4. Neraca → Hutang/Piutang → Piutang: kolom Wilayah dan Rute (Piutang Toko/Konsinyasi), penanda
   "otomatis dari kontrol"/"dicatat manual", filter Wilayah (termasuk "Belum ada wilayah"), dan
   pilihan Wilayah/Rute (opsional) di form piutang manual.
5. Modal Tagih menjelaskan bahwa pelunasan mengurangi Sisa Piutang di Rekap.

## Catatan desain
- Tombol Tagih TIDAK menulis ke `tagihanLama` kontrol: itu akan menggandakan "Total Harus Disetor Sales"
  dan merusak logika pembalikan alokasi saat kontrol diedit. Keterhubungan dibuat lewat data `terbayar`.
- Lokasi piutang otomatis dibaca dari toko SAAT INI (kontrol → toko → rute → wilayah), sama dengan Rekap.
- Field baru `wilayahId` / `ruteId` hanya di piutang manual; Firebase Rules hutangPiutang tidak membatasi
  field, jadi TIDAK perlu update Rules.

## File
- BARU  src/lib/piutangLokasi.js, tests/piutang-lokasi.test.mjs
- UBAH  src/features/rekap/TabRekap.jsx, src/features/bagihasil/NeracaKeuangan.jsx, src/features/kontrol/TabKontrol.jsx

6. submitBayar: nominal pelunasan divalidasi terhadap sisa TERBARU di data; nominal > sisa ditolak (sebelumnya Kas bisa lebih besar dari terbayar).
