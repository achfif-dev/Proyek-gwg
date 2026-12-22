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

// Sales pemegang 2 wilayah: mode "wilayah" = dibayar tiap siklus wilayah selesai,
// mode "gabungan" = sekali per putaran kedua wilayah.
export const kunciSinkron = (b) =>
  [b.wilayahId, b.wilayahId2 || "", b.wilayahId2 ? (b.modeSiklus || "wilayah") : ""].join("|");

function segmenItem(b, peta) {
  const ids = [b.wilayahId, b.wilayahId2].filter((id, i, a) => id && a.indexOf(id) === i);
  const semua = ids.flatMap(id => (peta[id] || []).map(s => ({ ...s, wilayahId: id })))
    .sort((x, y) => x.start.localeCompare(y.start));
  if (ids.length < 2 || b.modeSiklus !== "gabungan") return semua;
  const grup = [];
  semua.forEach(s => {
    const g = grup[grup.length - 1];
    if (!g || g.isi.includes(s.wilayahId)) grup.push({ start: s.start, end: s.end, isi: [s.wilayahId] });
    else { g.isi.push(s.wilayahId); if (s.end > g.end) g.end = s.end; }
  });
  return grup;
}

export function sinkronSiklus(b, peta) {
  const hasil = daftarSiklus(b).map(c => ({ ...c }));
  const segmen = segmenItem(b, peta);
  segmen.forEach((s, i) => {
    const sama = (c) => !s.wilayahId || !c.wilayahId || c.wilayahId === s.wilayahId;
    const kena = hasil.filter(c => sama(c) && c.mulai <= s.end && (c.selesai || c.mulai) >= s.start);
    const terakhir = !segmen.slice(i + 1).some(x => x.wilayahId === s.wilayahId);
    if (!kena.length) hasil.push({ mulai: s.start, selesai: s.end, nominal: b.nominal || 0, ...(s.wilayahId ? { wilayahId: s.wilayahId } : {}) });
    else if (terakhir && kena.length === 1 && kena[0].selesai < s.end) kena[0].selesai = s.end;
  });
  return hasil.sort((x, y) => String(x.mulai).localeCompare(String(y.mulai)));
}

export const totalBeban = (rinci) => rinci.reduce((s, b) => s + b.totalPeriode, 0);

// Laba bersih boleh negatif (rugi). Margin % hanya dikenakan pada sisa yang positif.
export function labaSebelumCadangan(metode, labaKotor, marginPct) {
  return metode === "otomatis" || labaKotor < 0 ? labaKotor : labaKotor * (marginPct / 100);
}
