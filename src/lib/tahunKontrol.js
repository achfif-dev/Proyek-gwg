// Tahun data kontrol yang belum dimuat ke memori (useDB hanya memuat TAHUN BERJALAN otomatis).
// Fungsi murni — dipakai App.jsx (muat otomatis + banner) dan tab Rekap / Bagi Hasil / Dashboard.

// Pada bulan 1..N tahun berjalan, Admin/Manajer otomatis ikut memuat tahun SEBELUMNYA (masa tutup buku
// Desember / rekap akhir tahun). Sales tidak — hemat kuota unduhan di lapangan.
export const BULAN_AKHIR_MUAT_TAHUN_SEBELUMNYA = 3;

// Tahun yang ADA di cloud, belum dimuat, dan belum diarsipkan (arsip punya banner sendiri).
export function tahunBelumDimuat(available, loaded, archived) {
  const sudah = new Set([...(loaded || []), ...(archived || [])].map(String));
  return (available || []).map(String).filter(y => !sudah.has(y)).sort();
}

// Tahun sebelumnya yang harus dimuat otomatis sekarang (atau null).
export function tahunSebelumnyaOtomatis({ now = new Date(), isManajer, available, loaded, archived }) {
  if (!isManajer) return null;
  if (now.getMonth() + 1 > BULAN_AKHIR_MUAT_TAHUN_SEBELUMNYA) return null;
  const prev = String(now.getFullYear() - 1);
  return tahunBelumDimuat(available, loaded, archived).includes(prev) ? prev : null;
}

// Tahun (dari daftar) yang beririsan dengan periode [start, end] berformat YYYY-MM-DD.
export function tahunDiPeriode(daftarTahun, start, end) {
  if (!start || !end) return [];
  return (daftarTahun || []).map(String).filter(y => `${y}-01-01` <= end && `${y}-12-31` >= start);
}
