// Hitung ulang satu wilayah harus menghasilkan rentang siklus yang sama dengan menghitung semuanya.
import test from "node:test";
import assert from "node:assert/strict";
import { computeSiklusSegmentsPerWilayah as hitung, rentangSiklusDenganDraft } from "../src/lib/dataHelpers.js";

test("siklus dengan draft sama dengan perhitungan penuh", () => {
  let benih = 7;
  const acak = (n) => (benih = (benih * 48271) % 2147483647) % n;
  const hari = (n) => new Date(Date.UTC(2026, 0, 1) + n * 86400000).toISOString().slice(0, 10);
  for (let ulang = 0; ulang < 200; ulang++) {
    const rute = Array.from({ length: 9 }, (_, i) => ({ id: "R" + i, wilayahId: "W" + (i % 3) }));
    const list = Array.from({ length: 20 + acak(150) }, () => {
      const t = acak(30);
      return { tokoId: "T" + t, ruteId: "R" + (t % 9), wilayahId: "W" + (t % 3), tanggal: hari(acak(120)) };
    });
    const dasar = hitung(list, rute);
    const wilayahId = "W" + acak(3), tanggal = hari(acak(150)), tokoId = acak(4) ? "T" + acak(30) : "";
    const penuh = hitung([...list, { wilayahId, tanggal, tokoId: tokoId || "__draft__" }], rute);
    const harap = Object.fromEntries(Object.entries(penuh).map(([w, s]) => [w, s.at(-1)]));
    assert.deepEqual(rentangSiklusDenganDraft(dasar, list, rute, wilayahId, tanggal, tokoId), harap);
  }
});
