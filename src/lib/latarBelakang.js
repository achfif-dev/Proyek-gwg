// Jembatan ke runner latar belakang (public/runners/sync-runner.js) — lihat komentar di file itu.
// Fungsi murni (siapkan/cocokkan) dipisah dari pembungkus plugin supaya bisa dites tanpa perangkat.
// Di web/PWA semua pembungkus tidak melakukan apa-apa (plugin hanya ada di APK).

export const LABEL_RUNNER = "com.gwg.superapp.sync";
export const MAKS_ENTRI = 500;
export const MAKS_BYTE = 1500000;

import { tandaUntuk } from "./sinkronDelta.js";

const versiOf = (e) => (e ? (e.v ?? e.ts) : undefined);

// Salinan antrean untuk runner: tanpa entri `denied`, urut `ts`, dipotong bila terlalu besar
// (yang terpotong tetap aman di IndexedDB dan dikirim aplikasi saat dibuka).
export function siapkanAntrean(entries, { maksEntri = MAKS_ENTRI, maksByte = MAKS_BYTE } = {}) {
  const urut = (entries || []).filter((e) => e && !e.denied && e.path)
    .sort((a, b) => ((a.ts || 0) - (b.ts || 0)) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const hasil = []; let byte = 0, terpotong = false;
  for (const e of urut) {
    const item = { path: e.path, value: e.value === undefined ? null : e.value, ts: e.ts || 0, v: versiOf(e) };
    const m = tandaUntuk(e.path);
    if (m) item.tanda = m;
    const ukuran = JSON.stringify(item).length;
    if (hasil.length >= maksEntri || byte + ukuran > maksByte) { terpotong = true; break; }
    hasil.push(item); byte += ukuran;
  }
  return { entries: hasil, terpotong };
}

// null bila ada yang kurang → runner tidak diberi kredensial (tidak akan mengirim apa pun).
export function buatKredensial({ apiKey, databaseURL, refreshToken, basePath } = {}) {
  if (!apiKey || !databaseURL || !refreshToken || !basePath) return null;
  return { apiKey, dbUrl: String(databaseURL).replace(/\/+$/, ""), basePath, refreshToken };
}

// Entri antrean lokal yang SUDAH dikirim runner (path sama DAN versi sama). Kalau pengguna
// mengedit path itu lagi setelahnya, versinya beda → tidak ikut dihapus.
export function entriSudahTerkirim(hasil, antreanLokal) {
  const sudah = new Set(((hasil && hasil.terkirim) || []).map((x) => `${x.path}|${x.v}`));
  if (!sudah.size) return [];
  return (antreanLokal || []).filter((e) => !e.denied && sudah.has(`${e.path}|${versiOf(e)}`));
}

async function plugin() {
  const { Capacitor } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return null;
  return (await import("@capacitor/background-runner")).BackgroundRunner;
}
async function kirim(event, details, timeoutMs) {
  try {
    const br = await plugin();
    if (!br) return null;
    const p = br.dispatchEvent({ label: LABEL_RUNNER, event, details: details || {} });
    if (!timeoutMs) return await p;
    // dispatchEvent bisa tak pernah selesai saat app di foreground → jangan menunggu selamanya.
    return await Promise.race([p, new Promise((r) => setTimeout(() => r(null), timeoutMs))]);
  } catch { return null; }
}

export const simpanAntreanKeLatar = ({ entries, kredensial }) =>
  kirim("simpanAntrean", { ...siapkanAntrean(entries), kredensial: kredensial || null }, 8000);
export const ambilHasilLatar = (timeoutMs = 4000) => kirim("ambilHasil", {}, timeoutMs);
export const hapusKredensialLatar = () => kirim("hapusKredensial", {}, 4000);

// Salin antrean ke runner SELAGI aplikasi masih terbuka. Menyalin saat app masuk background terlambat:
// plugin mematikan runner di onStop, sehingga dispatchEvent gagal diam-diam dan antrean tak pernah tersalin.
export function buatPenyalinLatar({ ambilAntrean, ambilKredensial, simpan = simpanAntreanKeLatar, jedaMs = 300 }) {
  let tunda = null, terakhir = null, rantai = Promise.resolve();
  const salin = () => {
    rantai = rantai.then(async () => {
      const entries = await ambilAntrean();
      const kredensial = ambilKredensial();
      const tanda = JSON.stringify([!!kredensial, entries.filter((e) => !e.denied).map((e) => [e.path, versiOf(e)])]);
      if (tanda === terakhir) return;
      if (await simpan({ entries, kredensial })) terakhir = tanda; // gagal → dicoba lagi pada panggilan berikutnya
    }).catch(() => {});
    return rantai;
  };
  return {
    jadwalkan: () => { if (!tunda) tunda = setTimeout(() => { tunda = null; salin(); }, jedaMs); },
    salin,
    batal: () => { clearTimeout(tunda); tunda = null; },
  };
}
