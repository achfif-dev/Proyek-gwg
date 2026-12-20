// Saklar AKUNTANSI (jurnal + Neraca lengkap) — fungsi murni, bisa dites.
//
// Disimpan di pengaturan/akuntansi: { mulai: "YYYY-MM-DD" }. Kosong / tidak ada = MATI (bawaan).
// Saat mati: tidak ada jurnal yang diposting, tidak ada Kas yang dibuat otomatis (Tagih piutang,
// Cairkan Bagi Hasil), dan tab akuntansi di Neraca disembunyikan. Kontrol, Bagi Hasil, dan
// Hutang/Piutang tetap jalan normal.
// Saat hidup: hanya transaksi bertanggal >= `mulai` yang dijurnal, jadi Jurnal Pembuka harus diisi
// di tanggal `mulai` agar saldo awalnya benar.
//
// Data pengaturan belum termuat (mis. baru buka aplikasi) dianggap MATI — arah yang aman: lebih
// baik melewatkan satu jurnal daripada memposting jurnal untuk instalasi yang tidak memakainya.

const FORMAT_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

export const pengaturanAkuntansi = (db) =>
  (db?.pengaturan || []).find((p) => p.id === "akuntansi") || null;

export const tanggalMulaiAkuntansi = (db) => {
  const m = pengaturanAkuntansi(db)?.mulai;
  return typeof m === "string" && FORMAT_TANGGAL.test(m) ? m : "";
};

export const akuntansiAktif = (db) => !!tanggalMulaiAkuntansi(db);

// Apakah transaksi bertanggal `tanggal` harus dijurnal/dicatat ke Kas?
export const akuntansiBerlaku = (db, tanggal) => {
  const m = tanggalMulaiAkuntansi(db);
  if (!m) return false;
  return tanggal ? String(tanggal) >= m : true;
};

// Section Neraca yang HANYA bermakna kalau akuntansi hidup.
export const SECTION_AKUNTANSI = ["ringkasan", "kas", "amortisasi", "neraca", "tutupbuku", "jurnalpembuka"];
