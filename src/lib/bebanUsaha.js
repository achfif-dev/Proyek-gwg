// Satu sumber perhitungan Beban Usaha (Dashboard, Bagi Hasil, Tren, Tutup Buku).
import { tglLokal } from "./format";

const bln = (s) => { const [y, m] = String(s || "").split("-").map(Number); return y && m ? y * 12 + m - 1 : null; };
const hari = (s) => Math.floor(Date.parse(s + "T00:00:00Z") / 86400000);

// Tanggal transaksi paling awal dari data yang sedang termuat.
export function awalData(...daftar) {
  let min = "";
  daftar.forEach(arr => (arr || []).forEach(k => { if (k.tanggal && (!min || k.tanggal < min)) min = k.tanggal; }));
  return min;
}

export function rincianBeban(list, bounds, awal) {
  const pStart = bln(bounds?.start), pEnd = bln(bounds?.end), kini = bln(tglLokal());
  return (list || []).map(b => {
    const nominalBulanan = Number(b.nominal) || 0;
    const frekuensi = b.frekuensi === "sekali" || b.frekuensi === "siklus" ? b.frekuensi : "bulanan";
    let multiplier = 0;
    if (pStart === null || pEnd === null) multiplier = 0;
    else if (frekuensi === "sekali") multiplier = 1;
    else if (frekuensi === "siklus") {
      // Nominal dibagi rata per hari kerja siklus, lalu diambil hari yang masuk periode.
      const a = hari(b.tanggalMulai), z = hari(b.tanggalSelesai);
      if (z >= a) multiplier = Math.max(0, Math.min(z, hari(bounds.end)) - Math.max(a, hari(bounds.start)) + 1) / (z - a + 1);
    } else {
      const mulai = bln(b.mulai) ?? bln(awal) ?? pStart;
      multiplier = Math.max(0, Math.min(pEnd, kini) - Math.max(pStart, mulai) + 1);
    }
    return { ...b, frekuensi, nominalBulanan, multiplier, totalPeriode: Math.round(nominalBulanan * multiplier) };
  });
}

export const totalBeban = (rinci) => rinci.reduce((s, b) => s + b.totalPeriode, 0);

// Laba bersih boleh negatif (rugi). Margin % hanya dikenakan pada sisa yang positif.
export function labaSebelumCadangan(metode, labaKotor, marginPct) {
  return metode === "otomatis" || labaKotor < 0 ? labaKotor : labaKotor * (marginPct / 100);
}
