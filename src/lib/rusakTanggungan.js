// Produk rusak: siapa yang menanggung nilainya. Hanya Admin/Manajer yang boleh menetapkannya
// (field `rusakTanggungan` dikunci di Firebase Rules, sama seperti pengaturan tag lokasi).
//   "tidak" (bawaan, juga bila field kosong) → hanya dicatat jumlahnya, tidak ada tagihan
//   "toko"  → toko membayar    → Piutang Toko/Konsinyasi (akun 1102)
//   "sales" → sales membayar   → Piutang Karyawan        (akun 1103)
// Nilai tagihan = pcs rusak × harga produk (harga yang sama dengan dasar penjualan).
export const TANGGUNGAN_RUSAK = {
  tidak: { label: "Tidak dibayar" },
  toko:  { label: "Dibayar toko",  kategori: "Piutang Toko/Konsinyasi", akun: "1102" },
  sales: { label: "Dibayar sales", kategori: "Piutang Karyawan",        akun: "1103" },
};
export const AKUN_PENDAPATAN_RUSAK = "4103"; // Pendapatan Lain-lain

export const tanggunganRusak = (rec) =>
  (rec && Object.prototype.hasOwnProperty.call(TANGGUNGAN_RUSAK, rec.rusakTanggungan)) ? rec.rusakTanggungan : "tidak";

export const totalPcsRusak = (rec, produkArr) =>
  (produkArr || []).reduce((s, p) => s + Math.max(0, Number(rec?.[`rusak_${p.id}`]) || 0), 0);

export const nilaiRusak = (rec, produkArr) =>
  (produkArr || []).reduce((s, p) => s + Math.max(0, Number(rec?.[`rusak_${p.id}`]) || 0) * (Number(p.harga) || 0), 0);

// Nilai yang benar-benar ditagihkan (0 bila "tidak dibayar").
export const nilaiTagihanRusak = (rec, produkArr) =>
  tanggunganRusak(rec) === "tidak" ? 0 : nilaiRusak(rec, produkArr);

// Baris jurnal tambahan untuk jurnal Kontrol (sumberTipe "kontrol"), atau [] bila tidak ada tagihan.
export function bangunBarisRusak(rec, produkArr) {
  const nilai = nilaiTagihanRusak(rec, produkArr);
  if (nilai <= 0) return [];
  return [
    { akun: TANGGUNGAN_RUSAK[tanggunganRusak(rec)].akun, debit: nilai, kredit: 0 },
    { akun: AKUN_PENDAPATAN_RUSAK, debit: 0, kredit: nilai },
  ];
}

// Apa yang harus dilakukan pada piutang rusak untuk 1 entri Kontrol.
//   { aksi:"tidak-ada" } | { aksi:"hapus", id } | { aksi:"buat"|"ubah", id, data }
// `piutang` = record hutangPiutang yang sudah ada (atau null). Piutang yang sudah dicicil tidak
// dihapus dan tidak berpindah pihak/kategori — hanya nominalnya yang diikutkan.
export function rencanaPiutangRusak(rec, produkArr, { piutang, namaToko, idBaru, istilahProduk = "Produk" }) {
  const nilai = nilaiTagihanRusak(rec, produkArr);
  const jenis = tanggunganRusak(rec);
  const terbayar = Number(piutang?.terbayar) || 0;
  if (nilai <= 0) {
    if (piutang && !terbayar) return { aksi: "hapus", id: piutang.id };
    return { aksi: "tidak-ada" };
  }
  const pihak = jenis === "toko" ? (namaToko || "Toko") : (rec.salesPelapor || "Sales");
  const keterangan = `${istilahProduk} rusak dari kunjungan kontrol ${rec.tanggal} (${namaToko || "Toko"}), ${jenis === "toko" ? "ditanggung toko" : "ditanggung sales"}.`;
  const data = { nominalAwal: nilai, tanggal: rec.tanggal, keterangan };
  if (piutang) {
    const ubahPihak = !terbayar ? { pihak, kategori: TANGGUNGAN_RUSAK[jenis].kategori } : {};
    return { aksi: "ubah", id: piutang.id, data: { ...data, ...ubahPihak }, pihakTerkunci: !!terbayar && piutang.kategori !== TANGGUNGAN_RUSAK[jenis].kategori };
  }
  return { aksi: "buat", id: idBaru, data: { ...data, tipe: "piutang", pihak, kategori: TANGGUNGAN_RUSAK[jenis].kategori, terbayar: 0, jatuhTempo: "", sumberKontrolId: rec.id, sumberJenis: "rusak" } };
}

// Entri dengan pcs rusak yang diajukan DIBAYAR (toko/sales) harus ditinjau Admin/Manajer secara manual:
// tidak ikut persetujuan otomatis 24 jam dan tidak boleh lolos lewat "tanpa persetujuan" milik Sales.
export const rusakButuhTinjauan = (rec, produkArr) =>
  tanggunganRusak(rec) !== "tidak" && totalPcsRusak(rec, produkArr) > 0;
