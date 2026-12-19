// Deteksi "toko terlewat" berbasis SIKLUS wilayah (definisi yang sama dengan Rekap Siklus:
// computeSiklusSegmentsPerWilayah). Satu siklus = satu putaran kunjungan ke semua rute di wilayah;
// tiap toko cukup dikontrol sekali per siklus, di rute mana pun sales kebetulan lewat.
//
// Untuk setiap hari D dan setiap rute R yang punya kontrol pada D:
//   • "belum selesai di siklus" (pending) = toko Aktif di R yang BELUM punya kontrol dalam siklus
//     berjalan sebelum D. Toko yang sudah dikontrol lebih awal di siklus ini, termasuk saat sales
//     mengambil sebagian rute lain bersamaan, otomatis tidak dihitung.
//   • R dianggap DIKERJAKAN pada D bila sales mengontrol ≥ AMBANG dari pending itu (dan ≥ MIN toko).
//     Beberapa toko R yang kebetulan dikontrol saat mengerjakan rute lain TIDAK membuat R dianggap
//     dikerjakan, jadi tidak memicu alarm. Alarm R baru muncul setelah sales benar-benar memulai R.
//   • Pending yang tidak dikontrol pada D dan tidak disusul pada/sesudah D = TERLEWAT.
// Alarm hilang sendiri begitu ada kontrol untuk toko itu, termasuk berstatus "Toko Tutup".
// Kontrol "menunggu" persetujuan dihitung kunjungan; "ditolak" tidak.
import { tambahHari } from "./analitikToko.js";
import { computeSiklusSegmentsPerWilayah } from "./dataHelpers.js";

export const AMBANG_RUTE_DIKERJAKAN = 0.5;
export const MIN_TOKO_DIKERJAKAN = 2;
export const JENDELA_HARI_BAWAAN = 3; // hari ini + 3 hari ke belakang
const RE_TGL = /^\d{4}-\d{2}-\d{2}/;

export function hitungTokoTerlewat({ toko, kontrol, rute, hariIni, jendelaHari = JENDELA_HARI_BAWAAN, wilayahIds = null }) {
  const ruteWil = new Map((rute || []).map((r) => [r.id, r.wilayahId]));
  const tokoById = new Map((toko || []).map((t) => [t.id, t]));

  const sah = [];
  const tglPerToko = new Map();   // tokoId -> [tanggal...] terurut
  const perHari = new Map();      // tanggal -> Map(ruteId -> { sales:Set })
  for (const k of kontrol || []) {
    if (!k || !k.tokoId || k.status === "ditolak" || !RE_TGL.test(k.tanggal || "")) continue;
    const tgl = k.tanggal.slice(0, 10);
    const t = tokoById.get(k.tokoId);
    const ruteId = t?.ruteId || k.ruteId || "";
    const wilayahId = ruteWil.get(ruteId) || k.wilayahId || "";
    sah.push({ tokoId: k.tokoId, tanggal: tgl, ruteId, wilayahId });
    (tglPerToko.get(k.tokoId) || tglPerToko.set(k.tokoId, []).get(k.tokoId)).push(tgl);
    if (!t || !t.ruteId) continue;
    const m = perHari.get(tgl) || perHari.set(tgl, new Map()).get(tgl);
    const r = m.get(t.ruteId) || m.set(t.ruteId, { sales: new Set() }).get(t.ruteId);
    if (k.createdBy) r.sales.add(String(k.createdBy).toLowerCase());
  }
  for (const arr of tglPerToko.values()) arr.sort();

  const segmen = computeSiklusSegmentsPerWilayah(sah.filter((k) => k.wilayahId), rute);
  const awalSiklus = (wilayahId, D) => {
    let awal = null;
    for (const s of segmen[wilayahId] || []) if (s.start <= D) awal = s.start; // urut lama → baru
    return awal;
  };

  const tokoPerRute = new Map();
  for (const t of toko || []) {
    if (!t || !t.ruteId || (t.status !== "Aktif" && t.status !== "Baru")) continue;
    (tokoPerRute.get(t.ruteId) || tokoPerRute.set(t.ruteId, []).get(t.ruteId)).push(t);
  }

  const sudah = new Set();
  const grup = new Map();
  for (let i = 0; i <= jendelaHari; i++) {
    const D = tambahHari(hariIni, -i);
    const rutes = perHari.get(D);
    if (!rutes) continue;
    for (const [ruteId, info] of rutes) {
      const wil = ruteWil.get(ruteId) || "";
      if (wilayahIds && !wilayahIds.includes(wil)) continue;
      const awal = awalSiklus(wil, D);
      if (!awal) continue;

      // toko di rute ini yang belum dikontrol dalam siklus berjalan, sebelum hari D
      const pending = [];
      for (const t of tokoPerRute.get(ruteId) || []) {
        const masuk = RE_TGL.test(t.tanggalMasuk || "") ? t.tanggalMasuk.slice(0, 10) : null;
        if (masuk && masuk > D) continue;
        const tgls = tglPerToko.get(t.id) || [];
        if (tgls.some((x) => x >= awal && x < D)) continue;           // sudah kebagian di siklus ini
        if (!tgls.length && (t.status !== "Aktif" || (masuk && masuk >= awal))) continue; // toko baru: belum waktunya
        pending.push(t);
      }
      const dikontrolD = pending.filter((t) => (tglPerToko.get(t.id) || []).includes(D));
      if (dikontrolD.length < MIN_TOKO_DIKERJAKAN || dikontrolD.length / pending.length < AMBANG_RUTE_DIKERJAKAN) continue; // rute belum "dimulai"

      for (const t of pending) {
        if (sudah.has(t.id)) continue;
        const tgls = tglPerToko.get(t.id) || [];
        if (tgls.length && tgls[tgls.length - 1] >= D) continue;     // dikontrol pada/sesudah D
        sudah.add(t.id);
        const key = `${D}|${ruteId}`;
        const g = grup.get(key) || grup.set(key, { tanggal: D, hariIni: D === hariIni, ruteId, wilayahId: wil, sales: [...info.sales], terkontrol: dikontrolD.length, sisaSiklus: pending.length, awalSiklus: awal, toko: [] }).get(key);
        const sebelum = [...tgls].reverse().find((x) => x < D) || null;
        g.toko.push({ tokoId: t.id, nama: t.nama || "(tanpa nama)", terakhir: sebelum });
      }
    }
  }

  const grupArr = [...grup.values()].sort((a, b) => b.tanggal.localeCompare(a.tanggal) || a.ruteId.localeCompare(b.ruteId));
  for (const g of grupArr) g.toko.sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id"));
  const hitung = (f) => grupArr.filter(f).reduce((s, g) => s + g.toko.length, 0);
  return { grup: grupArr, totalLalu: hitung((g) => !g.hariIni), totalHariIni: hitung((g) => g.hariIni) };
}
