// Galat BACA disimpan per tabel, lalu disaring menurut role saat ditampilkan.
// Daftar di bawah = tabel yang oleh Rules hanya boleh dibaca Admin/Manajer (deletedUsers: Admin).
// Penolakan untuk Sales/Viewer pada tabel ini memang disengaja, bukan "Gagal sync".

export const TABEL_TERBATAS = [
  "bagiHasilConfig", "kasTransaksi", "asetAmortisasi", "stockOpname", "hutangPiutang",
  "distribusiLog", "tutupBuku", "gudangTransaksi", "jurnalUmum", "daftarAkun",
  "saldoAkunBulanan", "lokasiKunjungan", "pengguna",
];

export function catatGalat(peta, id, pesan) {
  return peta[id] === pesan ? peta : { ...peta, [id]: pesan };
}

export function hapusGalat(peta, id) {
  if (!(id in peta)) return peta;
  const next = { ...peta };
  delete next[id];
  return next;
}

// role = role yang tercatat di tabel pengguna; null = daftar pengguna belum termuat
// (penolakan tabel terbatas ditahan dulu, dinilai ulang begitu role diketahui).
export function pilihGalat(peta, { role = null, superAdmin = false } = {}) {
  const berhak = superAdmin || role === "Admin" || role === "Manajer";
  for (const [id, pesan] of Object.entries(peta)) {
    const tabel = id.split("/")[0];
    if (!berhak && TABEL_TERBATAS.includes(tabel) && /permission/i.test(pesan)) continue;
    return `${id}: ${pesan}`;
  }
  return null;
}
