# Ranking Toko (Tab Rekap) — filter kunjungan & penjualan

Tujuan: menilai toko yang **tidak ada penjualan sama sekali** dalam rentang waktu terpilih,
dan toko yang **paling banyak penjualannya**.

## Fitur baru (Rekap → Ranking Toko)
- **Periode**: 3 bulan / 6 bulan / tahun ini / semua / **rentang tanggal bebas** (Dari–Sampai).
- **Jumlah Kunjungan**: Semua / Tepat N / Minimal N / Maksimal N (N = 0, 1, 2, 3, ...).
- **Produk Terjual (pcs)**: Semua / Tidak ada penjualan (0) / Ada penjualan (>0) / Minimal N / Maksimal N.
- **Urutkan**: Jumlah Terjual / Revenue / Jumlah Kunjungan, arah Tertinggi atau Terendah dulu.
- **Kunjungan yang dihitung**: semua, atau hanya toko buka (kunjungan berstatus Tutup/Bermasalah tidak dihitung).
- **Sertakan toko aktif tanpa kunjungan (0 kunjungan)** di periode itu (toko Non-Aktif tidak ikut).
- **Preset cepat**: Terlaris, Tanpa Penjualan (≥2 kunjungan), Reset filter.
- Kolom baru: Kunj. Ada Jual, Kunj. Tanpa Jual, **Nol Beruntun (terbaru)**, Terakhir Terjual, Terakhir Dikunjungi.
- Banner menampilkan jumlah toko dan jumlah toko tanpa penjualan; judul & nama file ekspor ikut filter.
- Semua filter tersimpan (usePersistedState) dan ikut ke ekspor Excel/PDF/JPG.

## Bug diperbaiki
- **"3/6 Bulan Terakhir" bergeser 1 bulan di WIB.** Batas dihitung dengan `new Date(y, m-2, 1).toISOString()`;
  di UTC+7 tanggal 1 pukul 00:00 lokal masih "bulan lalu" di UTC, jadi "3 bulan terakhir" sebenarnya
  mengambil 4 bulan. Sekarang memakai tanggal lokal (`tglLokal`).
- Kartu ringkasan Tutup / Tidak Terjual / Bermasalah di mode Ranking dulu selalu 0; sekarang terisi.
- Urutan seri (angka sama) sekarang stabil (metrik lain → nama alami), bukan acak.

## Status kunjungan otomatis berubah saat ada penjualan (Kontrol)
Kasus: toko A tutup saat didatangi, lalu dikunjungi lagi di hari yang sama (mis. saat pulang) dan ternyata
buka. Hasil kontrol yang lama cukup DIEDIT (tidak input baru), dan status tidak perlu diubah manual lagi:
- Di form Tambah/Edit Kontrol, begitu kolom **Terjual** diisi > 0, status "Toko Tutup" atau "Tidak Terjual"
  otomatis menjadi "Terjual" (kosong) dan muncul pemberitahuan hijau. "Bermasalah" dan "Isi Manual" tidak disentuh.
- Jaring pengaman saat simpan: status Tutup/Tidak Terjual tidak akan tersimpan bila ada produk terjual.
- Data lama yang kadung berstatus Tutup/Tidak Terjual padahal ada penjualan kini dihitung sebagai Terjual
  normal di Rekap/Ranking (normalisasi di `useAnalytics`); data di database tidak diubah.
- Kebalikannya (toko ternyata buka tetapi tidak ada yang terjual) tidak bisa dideteksi dari angka, karena
  entri Tutup pun terjual 0; tetap pilih "Tidak Terjual" (satu klik). Kolom Terjual tetap 0 = status wajib dipilih.
- File: `src/lib/statusKunjungan.js` (baru), `TabKontrol.jsx`, `useAnalytics.js`, `tests/status-kunjungan.test.mjs` (baru).

## Perbaikan zona waktu di seluruh aplikasi (tanggal UTC → tanggal lokal)
Pola `new Date().toISOString().slice(0,10)` memberi tanggal **UTC**: di WIB (UTC+7) pukul 00:00–06:59 hasilnya
masih "kemarin", dan `new Date(y, m, 1).toISOString()` jatuh ke akhir bulan LALU. Semua pemakaian untuk
tanggal bisnis diganti helper baru `tglLokal()` di `src/lib/format.js`:
- Bagi Hasil: default tanggal mulai (dulu 30 Nov, bukan 1 Des), bulan/akhir periode, tanggal kas keluar & distribusi, grafik tren 12 bulan.
- Neraca Keuangan: `todayStr`.
- Kontrol: tanggal penarikan toko, tanggal ubah status, cutoff diagnostik, tanggal "hari ini" di berbagai aksi.
- Master Toko: tanggal masuk toko baru & tanggal status.
- Rekap: default bulan & tanggal.
- Analitik (`useAnalytics`): `todayYmd` untuk YTD; Auto-backup harian (`useDB`): kunci tanggal; `autoUpgradeBaruToAktif`: tanggal hari ini.
- Template impor Excel: tanggal contoh.
Sengaja TIDAK diubah: stempel waktu ISO penuh (`ts`, `archivedAt`, `lockedAt`, log) dan nama file ekspor
(memang UTC & unik), aritmetika hari di `analitikToko.js` (murni UTC, sudah benar), serta konversi sel Tanggal
Excel di import Kontrol (bergantung cara pustaka xlsx membuat Date — perlu uji dengan file Excel asli).

## File
- `src/lib/format.js` — tambah `tglLokal()`.
- `src/hooks/useDB.js`, `useAnalytics.js`, `src/lib/dataHelpers.js`, `importUtils.js`,
  `features/bagihasil/TabBagiHasil.jsx`, `NeracaKeuangan.jsx`, `features/kontrol/TabKontrol.jsx`,
  `features/toko/TabToko.jsx` — ganti pola tanggal UTC.
- `src/lib/rankingToko.js` (baru) — logika murni, tanpa React/Firebase.
- `src/features/rekap/TabRekap.jsx` — state, panel filter, kolom, judul.
- `tests/ranking-toko.test.mjs` (baru) — 13 tes, lulus di zona waktu UTC, Asia/Jakarta, America/Los_Angeles.

## Catatan interpretasi
- 1 kunjungan = 1 entri kontrol bertoko pada periode terpilih (entri menunggu/ditolak sudah dibuang di useAnalytics).
- Kontrol **pertama** sebuah toko umumnya hanya stok awal (terjual 0); toko baru dengan 1 kunjungan tanpa
  penjualan belum tentu "tidak laku". Panel "Toko Konsisten Terjual" di bawah tabel tetap memakai seluruh data (tidak terikat periode).
- Data yang dihitung hanya yang sudah dimuat (tahun live); tahun yang sudah diarsipkan tidak ikut.
