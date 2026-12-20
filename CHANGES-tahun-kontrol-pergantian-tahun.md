# Pergantian tahun: data tahun lalu tidak lagi "hilang diam-diam" (20 Des 2026)

## Masalah
useDB hanya memuat TAHUN BERJALAN otomatis (KONTROL_LIVE_YEARS = 1). Mulai 1 Jan 2027 data 2026 tidak ada di memori:
Rekap/Bagi Hasil/Dashboard tampil Rp 0 untuk Desember 2026 tanpa peringatan (hanya tab Kontrol punya peringatan),
tombol "Muat tahun" tidak memuat jurnal (saldo akuntansi bisa kehilangan jurnal tahun lama), dan teks menu Cadangan
keliru menyebut 2 tahun otomatis dimuat.

## Perubahan
- A. `App.jsx` + `lib/tahunKontrol.js`: Januari-Maret, Admin/Manajer otomatis memuat tahun sebelumnya
  (kontrol + jurnal). Sales tidak (hemat kuota). Berhenti otomatis mulai April.
- B. `components/BannerTahunBelumDimuat.jsx`: banner oranye + tombol "Muat data tahun X".
  - Rekap: muncul bila periode terpilih menyentuh tahun belum dimuat (harian/bulanan/siklus/perputaran bulanan, dan
    kuartal/tahunan). Pilihan tahun di Rekap kini juga memuat tahun yang belum dimuat, berlabel "(belum dimuat)".
  - Bagi Hasil: bila periode (bulanan/tahunan/kustom) menyentuh tahun belum dimuat.
  - Dashboard: hanya Admin/Manajer, hanya Januari-Maret (tak mengganggu sepanjang tahun).
- C. Teks menu Cadangan diperbaiki sesuai perilaku sebenarnya.
- D. `hooks/useDB.js` `loadKontrolYear`: jurnal umum tahun yang sama ikut dimuat (dan dilepas saat tahun diarsipkan).
  Jurnal tahun lama baru digabung ke state setelah jurnal tahun berjalan tiba, supaya state tak sempat hanya berisi
  tahun lama.
- Tes: `tests/tahun-kontrol.test.mjs` (aturan muat otomatis, irisan periode, daftar tahun belum dimuat).

## Batas
- Memuat tahun lalu = unduhan tambahan (tahun 2026 hanya sejak 30 Jun 2026, jadi relatif kecil) untuk Admin/Manajer
  selama Jan-Mar.
- Belum diuji di perangkat/Firebase sungguhan; komponen banner belum di-render (react di sandbox tak lengkap).
  Cek manual setelah 1 Jan 2027: buka Rekap > Bulanan > Des 2026 dan Bagi Hasil > periode Des 2026 sebagai Admin.
- Muat otomatis memakai sambungan yang sama dengan muat manual; di sinyal lemah tahun lalu bisa baru lengkap
  beberapa menit kemudian (banner tetap tampil selama belum dimuat).
