// Logika murni (tanpa React/Firebase) untuk mode "Ranking Toko" di Tab Rekap.
//
// Tujuan: menilai toko dari sisi KUNJUNGAN dan PENJUALAN dalam rentang waktu terpilih —
//  - toko yang tidak ada penjualan sama sekali (mis. 3 kali dikunjungi, 0 pcs terjual),
//  - toko yang paling banyak penjualannya,
//  - filter jumlah kunjungan (tepat / minimal / maksimal N) dan jumlah produk terjual.
//
// Definisi:
//  - 1 KUNJUNGAN = 1 entri kontrol bertokoId pada rentang tanggal terpilih. Entri
//    "menunggu"/"ditolak" sudah dibuang di hulu (useAnalytics) sehingga tidak ikut.
//  - Opsi hitungKunjungan="buka": kunjungan berstatus "tutup"/"masalah" tidak dihitung
//    sebagai kunjungan (toko tutup bukan peluang jual) — sama dengan konsep
//    "bukan pengukuran" di analitikToko.js. Default "semua" = perilaku lama.
//  - totalTerjual = jumlah pcs semua produk pada kunjungan yang dihitung.
//
// Catatan: kontrol PERTAMA sebuah toko biasanya hanya mencatat stok awal sehingga terjual = 0
// walau bukan berarti "tidak laku". Ini tidak dikecualikan otomatis; UI memberi catatan.

import { naturalCompare, tglLokal } from "./format";

// tglLokal (tanggal lokal, bukan UTC) ada di ./format — diekspor ulang agar impor lama tetap jalan.
export { tglLokal };

// Batas periode (string YYYY-MM-DD, "" = tanpa batas) dari pilihan scope.
export function batasPeriodeRanking(scope, { dari = "", sampai = "" } = {}, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth();
  if (scope === "3bulan") return { dari: tglLokal(new Date(y, m - 2, 1)), sampai: "" };
  if (scope === "6bulan") return { dari: tglLokal(new Date(y, m - 5, 1)), sampai: "" };
  if (scope === "tahunIni") return { dari: `${y}-01-01`, sampai: "" };
  if (scope === "custom") return { dari: dari || "", sampai: sampai || "" };
  return { dari: "", sampai: "" }; // semua
}

export function labelPeriodeRanking(scope, { dari = "", sampai = "" } = {}) {
  if (scope === "3bulan") return "3 Bulan Terakhir";
  if (scope === "6bulan") return "6 Bulan Terakhir";
  if (scope === "tahunIni") return "Tahun Ini";
  if (scope === "custom") {
    if (dari && sampai) return `${dari} s/d ${sampai}`;
    if (dari) return `sejak ${dari}`;
    if (sampai) return `s/d ${sampai}`;
    return "Rentang Tanggal";
  }
  return "Semua Waktu";
}

const angka = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
// "" / null / undefined / bukan angka → null (filter dianggap belum diisi)
const angkaAtauNull = (v) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const STATUS_TIDAK_DIHITUNG = new Set(["tutup", "masalah"]);

/**
 * @param {object} p
 * @param {Array}  p.kontrol  analytics.kontrol (sudah di-enrich: tokoNama, ruteNama, wilayahNama, wilayahId, totalTerjual, totalRev, totalBonus)
 * @param {Array}  [p.toko]   db.toko — hanya dipakai bila sertakanTanpaKunjungan
 * @param {Array}  [p.rute]   db.rute
 * @param {Array}  [p.wilayah] db.wilayah
 * @param {Array}  [p.produkIds] id produk aktif (untuk akumulasi terjual_<id>)
 * @param {string} [p.filterWilayah]
 * @param {{dari:string,sampai:string}} [p.periode]
 * @param {"semua"|"buka"} [p.hitungKunjungan]
 * @param {"semua"|"tepat"|"min"|"maks"} [p.kunjunganOp]
 * @param {number|string} [p.kunjunganN]
 * @param {"semua"|"nol"|"ada"|"min"|"maks"} [p.penjualanOp]
 * @param {number|string} [p.penjualanN]
 * @param {boolean} [p.sertakanTanpaKunjungan]
 * @param {"terjual"|"revenue"|"kunjungan"} [p.urut]
 * @param {"desc"|"asc"} [p.arah]
 */
export function hitungRankingToko({
  kontrol = [], toko = [], rute = [], wilayah = [], produkIds = [],
  filterWilayah = "", periode = {}, hitungKunjungan = "semua",
  kunjunganOp = "semua", kunjunganN = "", penjualanOp = "semua", penjualanN = "",
  sertakanTanpaKunjungan = false, urut = "terjual", arah = "desc",
} = {}) {
  const dari = periode.dari || "";
  const sampai = periode.sampai || "";

  // 1) Saring baris kontrol: wilayah + rentang tanggal.
  const dalamPeriode = kontrol.filter(k =>
    k.tokoId &&
    (!filterWilayah || k.wilayahId === filterWilayah) &&
    (!dari || (k.tanggal || "") >= dari) &&
    (!sampai || (k.tanggal || "") <= sampai)
  );

  // 2) Kelompokkan per toko.
  const byToko = new Map();
  const baru = (k) => ({
    tokoId: k.tokoId, tokoNama: k.tokoNama, ruteNama: k.ruteNama, wilayahNama: k.wilayahNama,
    _visits: [], jumlahTutup: 0, jumlahTidakTerjual: 0, jumlahMasalah: 0,
  });
  dalamPeriode.forEach(k => {
    let g = byToko.get(k.tokoId);
    if (!g) { g = baru(k); byToko.set(k.tokoId, g); }
    // Hitungan status dari SEMUA kunjungan di periode (informasi), terlepas dari opsi hitungKunjungan.
    if (k.catatanStatus === "tutup") g.jumlahTutup++;
    else if (k.catatanStatus === "terjual") g.jumlahTidakTerjual++;
    else if (k.catatanStatus === "masalah") g.jumlahMasalah++;
    if (hitungKunjungan === "buka" && STATUS_TIDAK_DIHITUNG.has(k.catatanStatus)) return;
    g._visits.push(k);
  });

  // 3) Hitung metrik per toko.
  let list = [];
  byToko.forEach(g => {
    if (!g._visits.length) return; // hanya tutup/bermasalah & mode "buka" → diperlakukan sebagai tanpa kunjungan
    const visits = g._visits.slice().sort((a, b) =>
      (a.tanggal || "").localeCompare(b.tanggal || "") || String(a.id || "").localeCompare(String(b.id || "")));
    const r = {
      tokoId: g.tokoId, tokoNama: g.tokoNama, ruteNama: g.ruteNama, wilayahNama: g.wilayahNama,
      jumlahTutup: g.jumlahTutup, jumlahTidakTerjual: g.jumlahTidakTerjual, jumlahMasalah: g.jumlahMasalah,
      jumlahKunjungan: visits.length, kunjunganTerjual: 0, kunjunganNol: 0, nolBeruntun: 0,
      totalTerjual: 0, totalRev: 0, totalBonus: 0,
      terakhirDikunjungi: "", terakhirTerjual: "",
    };
    produkIds.forEach(id => { r[`terjual_${id}`] = 0; });
    visits.forEach(k => {
      const t = angka(k.totalTerjual);
      r.totalTerjual += t;
      r.totalRev += angka(k.totalRev);
      r.totalBonus += angka(k.totalBonus);
      if (t > 0) { r.kunjunganTerjual++; r.terakhirTerjual = k.tanggal || r.terakhirTerjual; }
      else r.kunjunganNol++;
      r.terakhirDikunjungi = k.tanggal || r.terakhirDikunjungi;
      produkIds.forEach(id => { r[`terjual_${id}`] += angka(k[`terjual_${id}`]); });
    });
    for (let i = visits.length - 1; i >= 0 && angka(visits[i].totalTerjual) <= 0; i--) r.nolBeruntun++;
    list.push(r);
  });

  // 4) Opsional: toko aktif yang TIDAK punya kunjungan (yang dihitung) di periode ini.
  if (sertakanTanpaKunjungan) {
    const sudah = new Set(list.map(r => r.tokoId));
    const ruteById = new Map(rute.map(x => [x.id, x]));
    const wilById = new Map(wilayah.map(x => [x.id, x]));
    toko.forEach(t => {
      if (!t || sudah.has(t.id) || t.status === "Non-Aktif") return;
      const ru = ruteById.get(t.ruteId);
      if (filterWilayah && (!ru || ru.wilayahId !== filterWilayah)) return;
      const wi = ru ? wilById.get(ru.wilayahId) : null;
      const g = byToko.get(t.id);
      const r = {
        tokoId: t.id, tokoNama: t.nama || "?", ruteNama: ru?.nama || "?", wilayahNama: wi?.nama || "?",
        jumlahTutup: g?.jumlahTutup || 0, jumlahTidakTerjual: g?.jumlahTidakTerjual || 0, jumlahMasalah: g?.jumlahMasalah || 0,
        jumlahKunjungan: 0, kunjunganTerjual: 0, kunjunganNol: 0, nolBeruntun: 0,
        totalTerjual: 0, totalRev: 0, totalBonus: 0, terakhirDikunjungi: "", terakhirTerjual: "",
      };
      produkIds.forEach(id => { r[`terjual_${id}`] = 0; });
      list.push(r);
    });
  }

  // 5) Filter jumlah kunjungan & jumlah produk terjual.
  const nK = angkaAtauNull(kunjunganN);
  if (kunjunganOp !== "semua" && nK !== null) {
    list = list.filter(r =>
      kunjunganOp === "tepat" ? r.jumlahKunjungan === nK
      : kunjunganOp === "min" ? r.jumlahKunjungan >= nK
      : kunjunganOp === "maks" ? r.jumlahKunjungan <= nK : true);
  }
  const nP = angkaAtauNull(penjualanN);
  if (penjualanOp === "nol") list = list.filter(r => r.totalTerjual === 0);
  else if (penjualanOp === "ada") list = list.filter(r => r.totalTerjual > 0);
  else if (penjualanOp === "min" && nP !== null) list = list.filter(r => r.totalTerjual >= nP);
  else if (penjualanOp === "maks" && nP !== null) list = list.filter(r => r.totalTerjual <= nP);

  // 6) Urutkan (tie-break stabil: metrik lain, lalu nama alami).
  const kunci = (r) => urut === "revenue" ? r.totalRev : urut === "kunjungan" ? r.jumlahKunjungan : r.totalTerjual;
  const sgn = arah === "asc" ? 1 : -1;
  list.sort((a, b) =>
    sgn * (kunci(a) - kunci(b)) ||
    sgn * (a.totalTerjual - b.totalTerjual) ||
    sgn * (a.totalRev - b.totalRev) ||
    naturalCompare(a.tokoNama || "", b.tokoNama || ""));

  // id = tokoId: dipakai <Table> untuk membandingkan baris antar-render (baris ranking tidak punya id lain).
  return list.map((r, i) => ({ ...r, id: r.tokoId, rank: i + 1 }));
}
