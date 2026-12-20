import test from "node:test";
import assert from "node:assert/strict";
import { keputusanMuatAwal as k } from "../src/lib/syncStatus.js";
import { seedPeta, pangkasPeta, bolehPangkas, idTerlindung } from "../src/lib/muatAwal.js";

test("lokal kosong + hasil kosong: tahan sampai koneksi stabil (bukan 'server kosong')", () => {
  assert.equal(k({ terhubung: true, jumlahBaru: 0, jumlahLokal: 0, lamaTerhubungMs: 12000 }), "tahan");
  assert.equal(k({ terhubung: true, jumlahBaru: 0, jumlahLokal: 0, lamaTerhubungMs: 46000 }), "terima");
});
test("lokal kosong + sudah ada data tiba: terima (tak ada yang bisa hilang)", () => {
  assert.equal(k({ terhubung: true, jumlahBaru: 5, jumlahLokal: 0, lamaTerhubungMs: 1000 }), "terima");
});
test("lokal kosong tapi tak terhubung: tetap tahan", () => {
  assert.equal(k({ terhubung: false, jumlahBaru: 0, jumlahLokal: 0 }), "tahan");
});

test("seedPeta: mengisi id lokal yang belum ada, tidak menimpa data server", () => {
  const peta = { a: { id: "a", v: "server" } }, seed = new Set();
  const n = seedPeta(peta, seed, [{ id: "a", v: "lokal" }, { id: "b", v: "lokal" }, null, { nama: "tanpa id" }]);
  assert.equal(n, 1);
  assert.equal(peta.a.v, "server");
  assert.equal(peta.b.v, "lokal");
  assert.deepEqual([...seed], ["b"]);
});

test("pangkasPeta: membuang seed tak terkonfirmasi, melindungi yang menunggu di antrean", () => {
  const peta = { a: 1, b: 2, c: 3 }, seed = new Set(["b", "c"]);
  const n = pangkasPeta(peta, seed, new Set(["c"]));
  assert.equal(n, 1);
  assert.deepEqual(Object.keys(peta).sort(), ["a", "c"]);
  assert.deepEqual([...seed], ["c"]);
});

test("bolehPangkas: butuh koneksi stabil, aliran diam, dan server sudah mengirim >=80% dari seed", () => {
  const dasar = { terhubung: true, lamaTerhubungMs: 60000, diamMs: 30000, jumlahServer: 900, seedAwal: 1000 };
  assert.equal(bolehPangkas(dasar), true);
  assert.equal(bolehPangkas({ ...dasar, terhubung: false }), false);
  assert.equal(bolehPangkas({ ...dasar, lamaTerhubungMs: 10000 }), false);
  assert.equal(bolehPangkas({ ...dasar, diamMs: 5000 }), false);
  assert.equal(bolehPangkas({ ...dasar, jumlahServer: 300 }), false);
  assert.equal(bolehPangkas({ ...dasar, seedAwal: 0 }), false);
});

test("idTerlindung: toko dan kontrol per tahun", () => {
  const antre = [{ path: "toko/T1" }, { path: "toko/T2/nama" }, { path: "kontrol/2026/K1" }, { path: "kontrol/2025/K9" }, { path: "produk/P1" }];
  assert.deepEqual([...idTerlindung(antre, "toko")].sort(), ["T1", "T2"]);
  assert.deepEqual([...idTerlindung(antre, "kontrol", 2026)], ["K1"]);
  assert.deepEqual([...idTerlindung(antre, "kontrol")].sort(), ["K1", "K9"]);
});
