// Ukuran tombol & kolom isian di layar HP. Disimpan di pengaturan/tampilan {ukuran} (diubah Admin
// di tab Pengguna), berlaku untuk semua perangkat. Teks 16px mencegah iPhone zoom saat kolom difokus.
export const UKURAN_TAMPILAN = {
  ringkas: { label: "Ringkas", tombol: 32, isian: 36, teks: 14 },
  sedang:  { label: "Sedang",  tombol: 36, isian: 40, teks: 16 },
  besar:   { label: "Besar",   tombol: 40, isian: 44, teks: 16 },
};
export const UKURAN_BAWAAN = "sedang";

export const pengaturanTampilan = (db) => (db?.pengaturan || []).find(p => p.id === "tampilan") || null;

export const ukuranTampilan = (db) => {
  const u = pengaturanTampilan(db)?.ukuran;
  return Object.hasOwn(UKURAN_TAMPILAN, u) ? u : UKURAN_BAWAAN;
};

export function terapkanUkuran(ukuran, el = document.documentElement) {
  const { tombol, isian, teks } = UKURAN_TAMPILAN[ukuran] || UKURAN_TAMPILAN[UKURAN_BAWAAN];
  el.style.setProperty("--gw-tombol", `${tombol}px`);
  el.style.setProperty("--gw-isian", `${isian}px`);
  el.style.setProperty("--gw-teks-isian", `${teks}px`);
}
