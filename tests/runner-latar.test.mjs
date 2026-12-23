import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { siapkanAntrean, buatKredensial, entriSudahTerkirim } from "../src/lib/latarBelakang.js";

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
  return { kv, log, panggil };
}
const J = (x) => JSON.parse(JSON.stringify(x)); // seberang realm vm
const resp = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const KRED = { apiKey: "KEY", dbUrl: "https://x.firebaseio.com/", basePath: "gwg_data/shared", refreshToken: "RT" };
const E = (path, ts, value = { a: ts }) => ({ path, value, ts, v: `${ts}-1` });
const serverNormal = (url) => url.includes("securetoken") ? resp(200, { id_token: "ID1", refresh_token: "RT", expires_in: "3600" }) : resp(200);

test("kirim antrean: urut ts, URL benar, token diperbarui, hasil dicatat", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.panggil("simpanAntrean", { entries: [E("kontrol/2026/K1", 2), E("toko/T1", 1)], kredensial: KRED });
  const hasil = await r.panggil("kirimAntrean");
  assert.equal(hasil.terkirim, 2); assert.equal(hasil.sisa, 0);
  const put = r.log.panggilan.filter((p) => p.opsi.method === "PUT");
  assert.match(put[0].url, /^https:\/\/x\.firebaseio\.com\/gwg_data\/shared\/toko\/T1\.json\?print=silent&auth=ID1$/);
  assert.match(put[1].url, /kontrol\/2026\/K1\.json/);       // toko (ts 1) sebelum kontrol (ts 2)
  const out = await r.panggil("ambilHasil");
  assert.deepEqual(J(out.terkirim.map((x) => x.path)), ["toko/T1", "kontrol/2026/K1"]);
  assert.deepEqual(J((await r.panggil("ambilHasil")).terkirim), []);   // dikosongkan setelah diambil
});
test("jaringan putus di tengah: berhenti, yang belum terkirim tetap tersimpan", async () => {
  let n = 0;
  const r = buatRunner({ server: (url) => { if (url.includes("securetoken")) return resp(200, { id_token: "ID", expires_in: "3600" }); if (++n === 2) throw new Error("net"); return resp(200); } });
  await r.panggil("simpanAntrean", { entries: [E("a/1", 1), E("a/2", 2), E("a/3", 3)], kredensial: KRED });
  const h = await r.panggil("kirimAntrean");
  assert.equal(h.terkirim, 1); assert.equal(h.sisa, 2);
  assert.equal(JSON.parse(r.kv.get("cq_antrean")).length, 2);
});
test("401 → refresh token sekali lalu ulang; 401 lagi → berhenti (tidak loop)", async () => {
  let id = 0, put = 0;
  const r = buatRunner({ server: (url) => { if (url.includes("securetoken")) return resp(200, { id_token: "ID" + (++id), expires_in: "3600" }); put++; return resp(401); } });
  await r.panggil("simpanAntrean", { entries: [E("a/1", 1)], kredensial: KRED });
  const h = await r.panggil("kirimAntrean");
  assert.equal(h.terkirim, 0); assert.equal(h.henti, "auth"); assert.ok(put <= 2);
});
test("403 (ditolak rules) tidak menahan entri lain dan tidak dicatat terkirim", async () => {
  const r = buatRunner({ server: (url) => url.includes("securetoken") ? resp(200, { id_token: "ID", expires_in: "3600" }) : (url.includes("/a/1.json") ? resp(403) : resp(200)) });
  await r.panggil("simpanAntrean", { entries: [E("a/1", 1), E("a/2", 2)], kredensial: KRED });
  const h = await r.panggil("kirimAntrean");
  assert.equal(h.ditolak, 1); assert.equal(h.terkirim, 1);
  assert.deepEqual(J((await r.panggil("ambilHasil")).terkirim.map((x) => x.path)), ["a/2"]);
});
test("nilai null dikirim sebagai penghapusan (PUT null)", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.panggil("simpanAntrean", { entries: [{ path: "toko/T9", value: null, ts: 1, v: "1-1" }], kredensial: KRED });
  await r.panggil("kirimAntrean");
  assert.equal(r.log.panggilan.find((p) => p.opsi.method === "PUT").opsi.body, "null");
});
test("tanpa kredensial / antrean kosong: tidak ada panggilan jaringan", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.panggil("kirimAntrean");
  await r.panggil("simpanAntrean", { entries: [E("a/1", 1)], kredensial: null });
  await r.panggil("kirimAntrean");
  assert.equal(r.log.panggilan.length, 0);
});
test("entri yang sudah dikirim tapi belum diakui app tidak dikirim ulang oleh snapshot berikutnya", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.panggil("simpanAntrean", { entries: [E("a/1", 1)], kredensial: KRED });
  await r.panggil("kirimAntrean");
  await r.panggil("simpanAntrean", { entries: [E("a/1", 1), E("a/2", 2)], kredensial: KRED });
  assert.deepEqual(J(JSON.parse(r.kv.get("cq_antrean")).map((e) => e.path)), ["a/2"]);
});
test("hapusKredensial membersihkan semuanya", async () => {
  const r = buatRunner({ server: serverNormal });
  await r.panggil("simpanAntrean", { entries: [E("a/1", 1)], kredensial: KRED });
  await r.panggil("hapusKredensial");
  assert.equal(r.kv.size, 0);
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

import { buatPenyalinLatar } from "../src/lib/latarBelakang.js";
test("antrean disalin saat berubah; gagal dicoba lagi; yang sama tidak diulang", async () => {
  let antre = [{ path: "toko/a", ts: 1 }], ok = false; const kiriman = [];
  const p = buatPenyalinLatar({ ambilAntrean: async () => antre, ambilKredensial: () => ({ a: 1 }),
    simpan: async (x) => { kiriman.push(x.entries.length); return ok ? {} : null; } });
  await p.salin(); ok = true; await p.salin(); await p.salin();
  antre = []; await p.salin();
  assert.deepEqual(kiriman, [1, 1, 0]);
});
