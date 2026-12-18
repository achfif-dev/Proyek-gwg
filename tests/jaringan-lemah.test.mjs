import test from "node:test";
import assert from "node:assert/strict";
import { parameterKirim, jedaSambungMs, ringkasAntrean, teksRingkasAntrean } from "../src/lib/syncStatus.js";

test("parameterKirim: normal lalu mengecil dan melonggar saat gagal beruntun", () => {
  assert.deepEqual(parameterKirim(0), { concurrency: 20, timeoutMs: 25000 });
  const seri = [0, 1, 2, 3].map(parameterKirim);
  for (let i = 1; i < seri.length; i++) {
    assert.ok(seri[i].concurrency < seri[i - 1].concurrency, "jendela harus makin kecil");
    assert.ok(seri[i].timeoutMs > seri[i - 1].timeoutMs, "batas waktu harus makin longgar");
  }
  assert.equal(parameterKirim(3).concurrency, 1);
});
test("parameterKirim: tidak turun di bawah 1 & tahan input aneh", () => {
  assert.equal(parameterKirim(50).concurrency, 1);
  assert.deepEqual(parameterKirim(-5), parameterKirim(0));
  assert.deepEqual(parameterKirim(undefined), parameterKirim(0));
  assert.deepEqual(parameterKirim("x"), parameterKirim(0));
});
test("jedaSambungMs: rapat di awal, renggang saat lama tanpa sinyal", () => {
  assert.equal(jedaSambungMs(0), 15000);
  assert.equal(jedaSambungMs(119999), 15000);
  assert.equal(jedaSambungMs(120000), 30000);
  assert.equal(jedaSambungMs(599999), 30000);
  assert.equal(jedaSambungMs(600000), 60000);
  assert.equal(jedaSambungMs(3600000), 60000);
});
test("ringkasAntrean: hitung kontrol/toko/lain, abaikan yang ditolak", () => {
  const r = ringkasAntrean([
    { path: "kontrol/2026/K1" }, { path: "kontrol/2026/K2" },
    { path: "toko/T1" }, { path: "jurnal/J1" },
    { path: "kontrol/2026/K3", denied: true },
  ]);
  assert.deepEqual(r, { total: 4, kontrol: 2, toko: 1, lainnya: 1 });
});
test("ringkasAntrean: kosong / null aman", () => {
  assert.deepEqual(ringkasAntrean([]), { total: 0, kontrol: 0, toko: 0, lainnya: 0 });
  assert.deepEqual(ringkasAntrean(null), { total: 0, kontrol: 0, toko: 0, lainnya: 0 });
});
test("teksRingkasAntrean: kosong bila tak ada antrean, rinci bila ada", () => {
  assert.equal(teksRingkasAntrean({ total: 0, kontrol: 0, toko: 0, lainnya: 0 }), "");
  assert.equal(teksRingkasAntrean(null), "");
  const t = teksRingkasAntrean({ total: 3, kontrol: 2, toko: 1, lainnya: 0 });
  assert.match(t, /2 hasil kontrol/);
  assert.match(t, /1 data toko/);
  assert.doesNotMatch(t, /data lain/);
});
