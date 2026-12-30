// ─────────────────────────────────────────────
//  FOTO KUNJUNGAN (Toko / Produk / Etalase) → Cloudinary
// ─────────────────────────────────────────────
// Foto TIDAK PERNAH disimpan di RTDB. Alurnya:
//   1. Sales memotret → dikompres di HP (maks 1280px, JPEG ~0.72 → ±100-250 KB).
//   2. Blob disimpan di IndexedDB lokal (antrean khusus foto, DB terpisah dari
//      antrean tulis RTDB supaya skema `gwg_offline_db` yang kritis tidak disentuh).
//   3. Saat online, blob di-upload ke Cloudinary (unsigned preset).
//   4. HANYA token pendek (±6 karakter) yang ditulis ke RTDB sebagai field
//      `foto_toko` / `foto_produk` / `foto_etalase` pada record kontrol.
//      URL penuh dibangun di klien dari cloud name + id kontrol + slot + token,
//      jadi tidak ada string URL panjang yang ikut tersalin ke backup RTDB.
//
// Konfigurasi (build-time, lihat env.example):
//   VITE_CLOUDINARY_CLOUD_NAME, VITE_CLOUDINARY_UPLOAD_PRESET, VITE_CLOUDINARY_FOLDER (opsional)

const ENV = (typeof import.meta !== "undefined" && import.meta.env) || {};
export const CLOUD_NAME = ENV.VITE_CLOUDINARY_CLOUD_NAME || "";
export const UPLOAD_PRESET = ENV.VITE_CLOUDINARY_UPLOAD_PRESET || "";
export const FOLDER = (ENV.VITE_CLOUDINARY_FOLDER || "gwg").replace(/[^A-Za-z0-9_\-/]/g, "");

export const SLOT_FOTO = [
  { key: "toko",    label: "Foto Toko",    hint: "Tampak depan toko" },
  { key: "produk",  label: "Foto Produk",  hint: "Produk / stok di rak" },
  { key: "etalase", label: "Foto Etalase", hint: "Etalase / display" },
];
export const SLOT_KEYS = SLOT_FOTO.map(s => s.key);
export const fieldFoto = (slot) => `foto_${slot}`;

export const fotoAktif = () => !!(CLOUD_NAME && UPLOAD_PRESET);
// Build-time: true = tombol "Galeri" disembunyikan, hanya kamera langsung (bukti foto lebih sulit dipalsukan).
export const WAJIB_KAMERA = String(ENV.VITE_FOTO_WAJIB_KAMERA || "").toLowerCase() === "true";

// ── Id & URL ────────────────────────────────────────────────────────────
// Token acak pendek; membuat public_id unik per penggantian foto (unsigned
// upload tidak boleh overwrite, jadi mengganti foto = token baru).
export function buatTokenFoto() {
  return Math.random().toString(36).slice(2, 8).padEnd(6, "0");
}
const bersihkan = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, "_");

// Tahun diambil dari awalan id kontrol (YYYY-MM-...), yang TIDAK berubah walau
// tanggal kontrol nanti diedit lintas tahun.
export function publicIdFoto(kontrolId, slot, token) {
  return `${FOLDER}/${bersihkan(String(kontrolId).slice(0, 4))}/${bersihkan(kontrolId)}_${slot}_${token}`;
}
// Foto MASTER toko (data toko, bukan bukti kunjungan): satu foto per toko, disimpan di field `fotoToko`.
export const publicIdFotoToko = (tokoId, token) => `${FOLDER}/master/${bersihkan(tokoId)}_${token}`;
export function urlFotoTokoThumb(tokoId, token, sisi = 160) {
  if (!CLOUD_NAME || !token) return "";
  return `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/c_fill,w_${sisi},h_${sisi},f_auto,q_auto/${publicIdFotoToko(tokoId, token)}`;
}
export function urlFotoTokoPenuh(tokoId, token) {
  if (!CLOUD_NAME || !token) return "";
  return `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/${publicIdFotoToko(tokoId, token)}.jpg`;
}
// Thumbnail = 1 transformasi per foto (dihitung sekali, lalu di-cache CDN).
export function urlThumb(kontrolId, slot, token, sisi = 160) {
  if (!CLOUD_NAME || !token) return "";
  return `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/c_fill,w_${sisi},h_${sisi},f_auto,q_auto/${publicIdFoto(kontrolId, slot, token)}`;
}
// Ukuran penuh = file asli yang sudah dikompres klien → TANPA transformasi (0 kredit transformasi).
export function urlPenuh(kontrolId, slot, token) {
  if (!CLOUD_NAME || !token) return "";
  return `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/${publicIdFoto(kontrolId, slot, token)}.jpg`;
}

// ── Cadangan folder ─────────────────────────────────────────────────────
// RTDB hanya menyimpan token; folder ikut ditentukan oleh build. Build lama (APK/Cloudflare)
// mengunggah ke "gwg/", Vercel ke "consiq/gwg/". Kalau foto tidak ada di FOLDER, coba folder lain.
const DAFTAR_FOLDER = [...new Set([FOLDER, "gwg", "consiq/gwg"])];
export function urlCadangan(url) {
  const m = /^(.*\/image\/upload\/(?:c_[^/]+\/)?)(.+?)\/((?:master|\d{4}|PLR[^/]?)\/[^/]+)$/.exec(String(url));
  if (!m) return null; // mis. pratinjau blob:
  const i = DAFTAR_FOLDER.indexOf(m[2]);
  const lanjut = i < 0 ? null : DAFTAR_FOLDER[i + 1];
  return lanjut ? `${m[1]}${lanjut}/${m[3]}` : null;
}
// Handler onError <img>: pindah ke folder berikutnya; `habis` dipanggil kalau semua gagal.
export function cobaFolderLain(e, habis) {
  const url = urlCadangan(e.currentTarget.src);
  if (url) e.currentTarget.src = url;
  else habis?.();
}

// ── Kompres di klien ────────────────────────────────────────────────────
export async function kompresFoto(file, { sisiMaks = 1280, kualitas = 0.72 } = {}) {
  if (!file || !/^image\//.test(file.type || "image/jpeg")) throw new Error("File bukan gambar");
  let bmp = null, imgEl = null;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    imgEl = await new Promise((res, rej) => {
      const u = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(u); res(im); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("Gambar tidak bisa dibaca")); };
      im.src = u;
    });
  }
  const w0 = bmp ? bmp.width : imgEl.naturalWidth, h0 = bmp ? bmp.height : imgEl.naturalHeight;
  const skala = Math.min(1, sisiMaks / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * skala)), h = Math.max(1, Math.round(h0 * skala));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp || imgEl, 0, 0, w, h);
  if (bmp && bmp.close) bmp.close();
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", kualitas));
  canvas.width = canvas.height = 0; // lepas memori canvas (HP lama)
  if (!blob) throw new Error("Gagal mengompres gambar");
  return blob;
}

// Lokasi & label di Media Library. Akun Cloudinary mode "dynamic folder" TIDAK membuat folder dari
// garis miring di public_id (semua file menumpuk di root), jadi folder dikirim terpisah lewat
// `asset_folder`. Public ID TIDAK diubah, sehingga foto lama tetap terbuka. `tags` bekerja di kedua mode:
// di Media Library filter tag "foto-kontrol" (atau "kontrol-2026-12" per bulan) lalu hapus sekaligus.
export function metaFotoKontrol(kontrolId) {
  if (String(kontrolId).startsWith("PLR")) return { assetFolder: `${FOLDER}/luar-rute`, tags: "foto-kontrol,luar-rute" };
  const bulan = bersihkan(String(kontrolId).slice(0, 7)); // YYYY-MM dari awalan id kontrol
  return { assetFolder: `${FOLDER}/kontrol/${bulan}`, tags: `foto-kontrol,kontrol-${bulan}` };
}
export const metaFotoToko = () => ({ assetFolder: `${FOLDER}/master-toko`, tags: "foto-toko-master" });

// ── Upload ke Cloudinary (unsigned) ─────────────────────────────────────
export async function unggahKeCloudinary(blob, publicId, meta = null, tanpaAssetFolder = false) {
  if (!fotoAktif()) throw new Error("Cloudinary belum dikonfigurasi");
  const fd = new FormData();
  fd.append("file", blob, "foto.jpg");
  fd.append("upload_preset", UPLOAD_PRESET);
  fd.append("public_id", publicId);
  if (meta?.tags) fd.append("tags", meta.tags);
  if (meta?.assetFolder && !tanpaAssetFolder) fd.append("asset_folder", meta.assetFolder);
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 60000) : null;
  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, { method: "POST", body: fd, signal: ctrl?.signal });
    if (res.ok) return { ok: true };
    let pesan = `HTTP ${res.status}`;
    try { const j = await res.json(); pesan = j?.error?.message || pesan; } catch { /* abaikan */ }
    // Upload sebelumnya sebenarnya sudah masuk tapi balasannya hilang → anggap sukses.
    if (/already exists/i.test(pesan)) return { ok: true };
    // Akun/preset lama menolak `asset_folder` → ulangi sekali tanpa parameter itu (tags tetap dikirim).
    if (meta?.assetFolder && !tanpaAssetFolder && /asset_folder/i.test(pesan)) return unggahKeCloudinary(blob, publicId, meta, true);
    // 4xx selain 408/429 = permanen (preset salah, file ditolak) — jangan diulang terus.
    const permanen = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
    return { ok: false, permanen, pesan };
  } catch (e) {
    return { ok: false, permanen: false, pesan: e?.name === "AbortError" ? "Timeout" : (e?.message || "Jaringan gagal") };
  } finally { if (timer) clearTimeout(timer); }
}

// ── Antrean offline (IndexedDB terpisah) ────────────────────────────────
const IDB_FOTO = "gwg_foto_db", STORE = "antrean";
const MAKS_UMUR_YATIM_MS = 90 * 24 * 3600 * 1000; // hanya untuk foto yang record-nya tidak ditemukan
const pendengar = new Set();
const kabari = () => pendengar.forEach(fn => { try { fn(); } catch { /* abaikan */ } });
export const langgananAntreanFoto = (fn) => { pendengar.add(fn); return () => pendengar.delete(fn); };

let dbPromise = null;
function bukaDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    try {
      const req = indexedDB.open(IDB_FOTO, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "key" }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}
const tx = async (mode, fn) => {
  const db = await bukaDB();
  if (!db) throw new Error("Penyimpanan lokal (IndexedDB) tidak tersedia");
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r && "result" in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
};
export const daftarAntreanFoto = () => tx("readonly", s => s.getAll()).then(a => a || []).catch(() => []);
const hapusItem = (key) => tx("readwrite", s => s.delete(key));
const simpanItem = (item) => tx("readwrite", s => s.put(item));

// Dipanggil saat Simpan kontrol: kompres → simpan ke antrean lokal. Mengembalikan token.
export async function tambahFotoAntrean({ kontrolId, slot, file, jenis = "kontrol" }) {
  const blob = await kompresFoto(file);
  const token = buatTokenFoto();
  await simpanItem({ key: `kontrol:${kontrolId}|${slot}`, jenis, refId: kontrolId, slot, token, blob, ts: Date.now(), tries: 0, nextAt: 0, error: "" });
  kabari();
  return token;
}
// Foto master toko (field `fotoToko` pada record toko). Satu foto per toko; pilihan baru menggantikan yang antre.
export async function tambahFotoTokoAntrean({ tokoId, file }) {
  const blob = await kompresFoto(file);
  const token = buatTokenFoto();
  await simpanItem({ key: `toko:${tokoId}`, jenis: "toko", refId: tokoId, slot: "master", token, blob, ts: Date.now(), tries: 0, nextAt: 0, error: "" });
  kabari();
  return token;
}

// Batalkan foto master toko yang masih antre (belum terkirim). Dipakai saat foto toko dihapus,
// supaya foto lama yang menunggu tidak terunggah & menulis token lagi setelah dihapus.
export async function hapusAntreanFotoToko(tokoId) {
  await hapusItem(`toko:${tokoId}`);
  kabari();
}

let sedangProses = false;
// handler = { kontrol: { ada(id), tulis(id, field, token) }, toko: { ada(id), tulis(id, field, token) } }
// ada(id) → record sudah ada di state lokal; tulis → menulis field ke RTDB lewat antrean tulis app.
export async function prosesAntreanFoto(handler) {
  if (sedangProses || !fotoAktif()) return { diproses: 0 };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { diproses: 0 };
  sedangProses = true;
  let diproses = 0;
  try {
    const items = await daftarAntreanFoto();
    for (const it of items) {
      if (it.nextAt && Date.now() < it.nextAt) continue;
      const isToko = it.jenis === "toko";
      const h = isToko ? handler.toko : (it.jenis === "luar" ? handler.luar : handler.kontrol);
      if (!h.ada(it.refId)) { // record belum sampai/dimuat: tunggu. Foto yang recordnya ada tidak pernah dibuang.
        if (Date.now() - it.ts > MAKS_UMUR_YATIM_MS) { await hapusItem(it.key); kabari(); }
        continue;
      }
      const pid = isToko ? publicIdFotoToko(it.refId, it.token) : publicIdFoto(it.refId, it.slot, it.token);
      const r = await unggahKeCloudinary(it.blob, pid, isToko ? metaFotoToko() : metaFotoKontrol(it.refId));
      if (r.ok) {
        // Item bisa saja dibatalkan (foto dihapus) selagi upload berjalan → jangan tulis token yatim.
        const masihAda = (await daftarAntreanFoto()).some(x => x.key === it.key && x.token === it.token);
        if (masihAda) h.tulis(it.refId, isToko ? "fotoToko" : fieldFoto(it.slot), it.token);
        await hapusItem(it.key);
        diproses++;
      } else {
        const tries = (it.tries || 0) + 1;
        // backoff: 30 dtk, 1, 2, 4, ... maks 30 menit; gagal permanen tetap disimpan agar terlihat
        const jeda = r.permanen ? 6 * 3600 * 1000 : Math.min(30 * 60000, 30000 * 2 ** (tries - 1));
        await simpanItem({ ...it, tries, nextAt: Date.now() + jeda, error: r.pesan });
      }
      kabari();
    }
  } finally { sedangProses = false; }
  return { diproses };
}
