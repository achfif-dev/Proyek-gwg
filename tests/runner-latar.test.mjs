import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { siapkanAntrean, buatKredensial, entriSudahTerkirim, simpanAntreanKeLatar, ambilHasilLatar, hapusKredensialLatar, buatPenyalinLatar } from "../src/lib/latarBelakang.js";

// ── Muat runner di sandbox seperti mesin headless: hanya addEventListener, CapacitorKV, fetch, setTimeout ──
function buatRunner({ server }) {
  const kv = new Map(), handler = {}, log = { panggilan: [] };
  const sandbox = {
    console, setTimeout, clearTimeout, Promise, JSON, Date, encodeURIComponent, parseInt, Array, String, Error,
    CapacitorKV: {
      get: async (k) => ({ value: kv.has(k) ? kv.get(k) : null }),
      set: async (k, v) => { kv.set(k, v); }, remove: async (k) => { kv.delete(k); },
    },
    addEventListener: (nama, fn) => { handler[nama] = fn; },
    fetch: async (url, opsi) => { log.panggilan.push({ url, opsi }); return server(url, opsi); },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(new URL("../public/runners/sync-runner.js", import.meta.url), "utf8"), sandbox);
  const panggil = (nama, args) => new Promise((res, rej) => handler[nama](res, rej, args));
  const buka = async () => ({ get: async (k) => kv.get(k) ?? null, set: async (k, v) => { kv.set(k, v); }, remove: async (k) => { kv.delete(k); } });
  const salin = (entries, kredensial = KRED) => { buatPenyalinLatar({}); return simpanAntreanKeLatar({ entries, kredensial }, buka); };
  return { kv, log, panggil, buka, salin };
}
const J = (x) => JSON.parse(JSON.stringify(x)); // seberang realm vm
const resp = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const KRED = { apiKey: "KEY", dbUrl: "https://x.firebaseio.com/", basePath: "gwg_data/shared", refreshToken: "RT" };
const E = (path, ts, value = { a: ts }) => ({ path, value, ts, v: `${ts}-1` });
const serverNormal = (url) => url.includes("securetoken") ? resp(200, { id_token: "ID1", refresh_token: "RT", expires_in: "3600" }) : resp(200);

test("kirim antrean: urut ts, URL benar, hasil bisa dibaca aplikasi, tidak dikirim dua kali", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.salin([E("kontrol/2026/K1", 2), E("toko/T1", 1)]);
  assert.equal((await r.panggil("kirimAntrean")).terkirim, 2);
  const put = r.log.panggilan.filter((p) => p.opsi.method === "PUT");
  assert.match(put[0].url, /gwg_data\/shared\/toko\/T1\.json\?print=silent&auth=ID1$/);
  assert.match(put[1].url, /kontrol\/2026\/K1\.json/);
  assert.deepEqual((await ambilHasilLatar(r.buka)).terkirim.map((x) => x.path), ["toko/T1", "kontrol/2026/K1"]);
  assert.equal((await r.panggil("kirimAntrean")).terkirim, 0);
});
// Mesin runner asli memberi status -1 untuk semua HTTP >= 400.
const tolak = (cocok) => (url) => url.includes("securetoken") ? serverNormal(url) : (cocok(url) ? resp(-1) : resp(200));
test("entri ditolak tidak menahan entri lain", async () => {
  const r = buatRunner({ server: tolak((u) => u.includes("/a/1.json")) });
  await r.salin([E("a/1", 1), E("a/2", 2)]);
  const h = await r.panggil("kirimAntrean");
  assert.equal(h.terkirim, 1); assert.equal(h.gagal, 1); assert.equal(h.sisa, 1);
});
test("record yang gagal: field & kontrol turunannya ikut ditahan", async () => {
  const r = buatRunner({ server: tolak((u) => u.includes("/toko/T1.json")) });
  await r.salin([E("toko/T1", 1), E("toko/T1/status", 2), E("kontrol/2026/K1", 3, { tokoId: "T1" }), E("toko/T2", 4)]);
  const h = await r.panggil("kirimAntrean");
  assert.equal(h.terkirim, 1); assert.equal(h.dilewati, 2);
});
test("entri yang sudah dikirim/diganti aplikasi selagi runner berjalan tidak dikirim (tidak menimpa data baru)", async () => {
  let r;
  r = buatRunner({ server: (url) => { if (url.includes("/a/1.json")) r.kv.set("cq_antrean", "[]"); return serverNormal(url); } });
  await r.salin([E("a/1", 1), E("a/2", 2)]);
  const h = await r.panggil("kirimAntrean");
  assert.equal(h.terkirim, 1); assert.equal(h.dilewati, 1);
});
test("salinan diperbarui aplikasi → runner tidak mengirim data lama", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.salin([E("a/1", 1)]); await r.salin([]);
  await r.panggil("kirimAntrean");
  assert.equal(r.log.panggilan.length, 0);
});
test("gagal beruntun dibatasi", async () => {
  const r = buatRunner({ server: tolak(() => true) });
  await r.salin(Array.from({ length: 40 }, (_, i) => E("a/" + i, i + 1)));
  const h = await r.panggil("kirimAntrean");
  assert.equal(h.gagal, 15); assert.equal(h.sisa, 40);
});
test("nilai null dikirim sebagai penghapusan (PUT null)", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.salin([{ path: "toko/T9", value: null, ts: 1, v: "1-1" }]);
  await r.panggil("kirimAntrean");
  assert.equal(r.log.panggilan.find((p) => p.opsi.method === "PUT").opsi.body, "null");
});
test("logout menghapus semuanya dan kredensial tidak ditulis lagi", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.salin([E("a/1", 1)]);
  await hapusKredensialLatar(r.buka);
  assert.equal(r.kv.size, 0);
  await simpanAntreanKeLatar({ entries: [E("a/1", 1)], kredensial: KRED }, r.buka);
  assert.equal(r.kv.has("cq_kred"), false);
});

// ── Sisi web ──
test("siapkanAntrean: buang denied, urut ts, potong bila kebanyakan", () => {
  const s = siapkanAntrean([E("b", 2), { ...E("c", 3), denied: true }, E("a", 1)]);
  assert.deepEqual(s.entries.map((e) => e.path), ["a", "b"]); assert.equal(s.terpotong, false);
  const p = siapkanAntrean([E("a", 1), E("b", 2), E("c", 3)], { maksEntri: 2 });
  assert.equal(p.entries.length, 2); assert.equal(p.terpotong, true);
});
test("buatKredensial: null bila kurang; URL dirapikan", () => {
  assert.equal(buatKredensial({ apiKey: "k", databaseURL: "u", basePath: "b" }), null);
  assert.equal(buatKredensial({ apiKey: "k", databaseURL: "https://u/", refreshToken: "r", basePath: "b" }).dbUrl, "https://u");
});
test("entriSudahTerkirim: cocok path+versi; edit ulang (versi beda) tidak ikut", () => {
  const lokal = [E("a/1", 1), { path: "a/2", value: 1, ts: 9, v: "9-1" }];
  const hasil = { terkirim: [{ path: "a/1", v: "1-1" }, { path: "a/2", v: "2-1" }] };
  assert.deepEqual(entriSudahTerkirim(hasil, lokal).map((e) => e.path), ["a/1"]);
  assert.deepEqual(entriSudahTerkirim(null, lokal), []);
});

test("antrean disalin saat berubah; gagal dicoba lagi; yang sama tidak diulang", async () => {
  let antre = [{ path: "toko/a", ts: 1 }], ok = false; const kiriman = [];
  const p = buatPenyalinLatar({ ambilAntrean: async () => antre, ambilKredensial: () => ({ a: 1 }),
    simpan: async (x) => { kiriman.push(x.entries.length); return ok ? {} : null; } });
  await p.salin(); ok = true; await p.salin(); await p.salin();
  antre = []; await p.salin();
  assert.deepEqual(kiriman, [1, 1, 0]);
});
