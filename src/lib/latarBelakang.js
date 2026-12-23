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

// ── Akses penyimpanan runner ───────────────────────────────────────────────────────────────
// SharedPreferences bernama LABEL_RUNNER = tempat CapacitorKV milik runner. Ditulis langsung, TANPA
// dispatchEvent: runner dimatikan plugin saat app di latar belakang, sehingga salinan tak bisa diperbarui.
// JANGAN mengembalikan objek plugin Capacitor dari fungsi async: Promise menganggapnya "thenable"
// (memanggil plugin.then()) dan menggantung selamanya. Kembalikan objek biasa.
export const KUNCI = { antrean: "cq_antrean", kred: "cq_kred", terkirim: "cq_terkirim" };

async function penyimpananNative() {
  const { Capacitor } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return null;
  const { Preferences } = await import("@capacitor/preferences");
  await Preferences.configure({ group: LABEL_RUNNER });
  return {
    get: async (key) => (await Preferences.get({ key })).value,
    set: (key, value) => Preferences.set({ key, value }),
    remove: (key) => Preferences.remove({ key }),
  };
}

let keluar = false;               // true setelah logout: kredensial tidak boleh ditulis lagi
let rantaiSimpan = Promise.resolve(); // operasi berurutan (salin vs hapus tidak saling menyalip)
function antre(buka, kerja) {
  const p = rantaiSimpan.then(async () => {
    const s = await buka();
    return s ? kerja(s) : null;
  }).catch(() => null);
  rantaiSimpan = p;
  return p;
}

export const simpanAntreanKeLatar = ({ entries, kredensial }, buka = penyimpananNative) =>
  antre(buka, async (s) => {
    if (kredensial && !keluar) {
      let lama = {};
      try { lama = JSON.parse(await s.get(KUNCI.kred)) || {}; } catch { /* kosong */ }
      // token sama → biarkan idToken yang sudah diperbarui runner
      if (lama.refreshToken !== kredensial.refreshToken) await s.set(KUNCI.kred, JSON.stringify(kredensial));
    }
    const hasil = siapkanAntrean(entries);
    await s.set(KUNCI.antrean, JSON.stringify(hasil.entries));
    return { disimpan: hasil.entries.length };
  });

// cq_terkirim hanya ditulis runner (tidak dihapus di sini → tidak ada balapan).
export const ambilHasilLatar = (buka = penyimpananNative) =>
  antre(buka, async (s) => {
    let terkirim = [];
    try { terkirim = JSON.parse(await s.get(KUNCI.terkirim)) || []; } catch { /* kosong */ }
    return { terkirim };
  });

export const hapusKredensialLatar = (buka = penyimpananNative) => {
  keluar = true;
  return antre(buka, async (s) => { for (const k of Object.values(KUNCI)) await s.remove(k); return true; });
};

// Salin antrean ke penyimpanan runner setiap kali antrean berubah (termasuk saat app di latar belakang).
export function buatPenyalinLatar({ ambilAntrean, ambilKredensial, simpan = simpanAntreanKeLatar, jedaMs = 300 }) {
  keluar = false; // sesi login baru
  let tunda = null, terakhir = null, rantai = Promise.resolve();
  const salin = () => {
    rantai = rantai.then(async () => {
      const entries = await ambilAntrean();
      const kredensial = ambilKredensial();
      const tanda = JSON.stringify([kredensial && kredensial.refreshToken, entries.filter((e) => !e.denied).map((e) => [e.path, versiOf(e)])]);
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
