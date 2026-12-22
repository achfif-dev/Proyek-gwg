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
    if (frekuensi === "siklus") {
      // Tiap siklus punya nominal sendiri, dibagi rata per hari kerjanya.
      const total = daftarSiklus(b).reduce((s, c) => {
        const a = hari(c.mulai), z = hari(c.selesai);
        if (!(z >= a) || pStart === null || pEnd === null) return s;
        const n = Math.max(0, Math.min(z, hari(bounds.end)) - Math.max(a, hari(bounds.start)) + 1);
        return s + (Number(c.nominal) || 0) * n / (z - a + 1);
      }, 0);
      return { ...b, frekuensi, nominalBulanan, multiplier: 1, totalPeriode: Math.round(total) };
    }
    if (pStart === null || pEnd === null) multiplier = 0;
    else if (frekuensi === "sekali") multiplier = 1;
    else {
      const mulai = bln(b.mulai) ?? bln(awal) ?? pStart;
      multiplier = Math.max(0, Math.min(pEnd, kini) - Math.max(pStart, mulai) + 1);
    }
    return { ...b, frekuensi, nominalBulanan, multiplier, totalPeriode: Math.round(nominalBulanan * multiplier) };
  });
}

export const daftarSiklus = (b) => b.siklus ||
  (b.tanggalMulai ? [{ mulai: b.tanggalMulai, selesai: b.tanggalSelesai, nominal: b.nominal }] : []);

// Sinkron dengan hasil deteksi Rekap → Siklus Wilayah. Entri lama tidak diubah
// nominalnya; hanya siklus terakhir yang tanggal selesainya boleh maju.
export function sinkronSiklus(b, segmen) {
  const hasil = daftarSiklus(b).map(c => ({ ...c }));
  (segmen || []).forEach((s, i) => {
    const kena = hasil.filter(c => c.mulai <= s.end && (c.selesai || c.mulai) >= s.start);
    if (!kena.length) hasil.push({ mulai: s.start, selesai: s.end, nominal: b.nominal || 0 });
    else if (i === segmen.length - 1 && kena.length === 1 && kena[0].selesai < s.end) kena[0].selesai = s.end;
  });
  return hasil.sort((x, y) => String(x.mulai).localeCompare(String(y.mulai)));
}

export const totalBeban = (rinci) => rinci.reduce((s, b) => s + b.totalPeriode, 0);

// Laba bersih boleh negatif (rugi). Margin % hanya dikenakan pada sisa yang positif.
export function labaSebelumCadangan(metode, labaKotor, marginPct) {
  return metode === "otomatis" || labaKotor < 0 ? labaKotor : labaKotor * (marginPct / 100);
}
