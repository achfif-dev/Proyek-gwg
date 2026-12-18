import test from "node:test";
import assert from "node:assert/strict";
import { kirimEntriRest, urlTulisRest } from "../src/lib/kirimRest.js";
import { parameterKirim, jedaPutusSambungMs, UMUR_SAMBUNGAN_MIN_MS } from "../src/lib/syncStatus.js";

const E = (path, ts, value = { a: ts }) => ({ path, value, ts, v: `${ts}-1` });
const ok = () => ({ ok: true, status: 200 });
const st = (s) => ({ ok: false, status: s });
const dasar = { dbUrl: "https://x.firebaseio.com/", basePath: "gwg_data/shared", ambilToken: async () => "TOK" };

test("urlTulisRest: root, segmen di-encode, token di query", () => {
  assert.equal(urlTulisRest("https://x.firebaseio.com/", "a/b", "toko/T 1/stok_R 7", "t k"),
    "https://x.firebaseio.com/a/b/toko/T%201/stok_R%207.json?print=silent&auth=t%20k");
});
test("kirim berurutan ts (toko sebelum kontrol), PUT, hasil memuat entri terkirim", async () => {
  const urls = [];
  const h = await kirimEntriRest({ ...dasar, entries: [E("kontrol/2026/K1", 2), E("toko/T1", 1)], fetchImpl: async (u, o) => { urls.push([u, o.method]); return ok(); } });
  assert.deepEqual(h.terkirim.map((e) => e.path), ["toko/T1", "kontrol/2026/K1"]);
  assert.ok(urls.every(([, m]) => m === "PUT")); assert.match(urls[0][0], /toko\/T1\.json/);
});
test("galat jaringan: berhenti, entri setelahnya tidak dikirim (urutan terjaga)", async () => {
  let n = 0;
  const h = await kirimEntriRest({ ...dasar, entries: [E("a/1", 1), E("a/2", 2), E("a/3", 3)], fetchImpl: async () => { if (++n === 2) throw new Error("net"); return ok(); } });
  assert.equal(h.terkirim.length, 1); assert.equal(h.berhenti, "net");
});
test("401: token diperbarui sekali lalu entri diulang; 401 lagi → berhenti", async () => {
  let panggil = 0, refresh = 0;
  const h1 = await kirimEntriRest({ ...dasar, ambilToken: async (p) => { if (p) refresh++; return "T"; }, entries: [E("a/1", 1)], fetchImpl: async () => (++panggil === 1 ? st(401) : ok()) });
  assert.equal(h1.terkirim.length, 1); assert.equal(refresh, 1);
  const h2 = await kirimEntriRest({ ...dasar, entries: [E("a/1", 1)], fetchImpl: async () => st(401) });
  assert.equal(h2.terkirim.length, 0); assert.equal(h2.berhenti, "auth");
});
test("403 dilewati tanpa menahan entri lain; 5xx menghentikan", async () => {
  const h = await kirimEntriRest({ ...dasar, entries: [E("a/1", 1), E("a/2", 2)], fetchImpl: async (u) => (u.includes("/a/1.json") ? st(403) : ok()) });
  assert.equal(h.ditolak, 1); assert.equal(h.terkirim.length, 1);
  const h5 = await kirimEntriRest({ ...dasar, entries: [E("a/1", 1)], fetchImpl: async () => st(503) });
  assert.equal(h5.berhenti, "http 503");
});
test("penjaga boleh(): entri yang ditolak penjaga dilewati (mencegah nilai lama SDK menimpa nilai baru)", async () => {
  const h = await kirimEntriRest({ ...dasar, entries: [E("a/1", 1), E("a/2", 2)], boleh: (e) => e.path !== "a/1", fetchImpl: async () => ok() });
  assert.equal(h.dilewati, 1); assert.deepEqual(h.terkirim.map((e) => e.path), ["a/2"]);
});
test("denied diabaikan; value undefined dikirim sebagai null; tanpa token → berhenti", async () => {
  let body;
  const h = await kirimEntriRest({ ...dasar, entries: [{ ...E("a/1", 1), denied: true }, { path: "a/2", value: undefined, ts: 2, v: "2-1" }], fetchImpl: async (u, o) => { body = o.body; return ok(); } });
  assert.equal(h.terkirim.length, 1); assert.equal(body, "null");
  const t = await kirimEntriRest({ ...dasar, ambilToken: async () => "", entries: [E("a/1", 1)], fetchImpl: async () => ok() });
  assert.equal(t.berhenti, "token kosong");
});
test("timeout HTTP: berhenti (tidak menggantung)", async () => {
  const h = await kirimEntriRest({ ...dasar, timeoutMs: 30, entries: [E("a/1", 1)], fetchImpl: () => new Promise(() => {}) });
  assert.equal(h.terkirim.length, 0); assert.equal(h.berhenti, "timeout");
});

test("parameterKirim: batas waktu cukup panjang untuk sinkron ulang (≥ 60 dtk setelah gagal pertama)", () => {
  assert.equal(parameterKirim(0).timeoutMs, 25000);
  assert.ok(parameterKirim(1).timeoutMs >= 60000);
  assert.ok(parameterKirim(3).timeoutMs >= parameterKirim(2).timeoutMs);
});
test("jedaPutusSambungMs: backoff naik dan dibatasi; koneksi muda dilindungi", () => {
  const s = [0, 1, 2, 3, 4, 9].map(jedaPutusSambungMs);
  assert.deepEqual(s, [30000, 30000, 60000, 120000, 240000, 240000]);
  assert.ok(UMUR_SAMBUNGAN_MIN_MS >= 60000);
});
