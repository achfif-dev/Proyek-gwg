import test from "node:test";
import assert from "node:assert/strict";
import { drainQueue } from "../src/lib/offlineStore.js";
import { parameterKirim } from "../src/lib/syncStatus.js";

// Simulasi "sinyal setengah hidup": bila lebih dari KAPASITAS tulisan dikirim BERSAMAAN dalam satu
// jendela, bandwidth runtuh dan SEMUA tulisan di jendela itu tak pernah dibalas (kena timeout).
function buatSimulasi(jumlah, kapasitas) {
  const antrean = Array.from({ length: jumlah }, (_, i) => ({ path: `kontrol/2026/K${i}`, value: { i }, ts: i }));
  const store = {
    getAll: async () => antrean.slice(),
    removeMany: async (es) => { es.forEach(e => { const k = antrean.findIndex(a => a.path === e.path); if (k >= 0) antrean.splice(k, 1); }); },
    markDenied: async () => true,
  };
  // Satu "jendela" = semua send() yang dipanggil sinkron dalam satu putaran (satu irisan drainQueue).
  let jendela = null;
  const send = () => {
    if (!jendela) { const j = { n: 0 }; jendela = j; queueMicrotask(() => { if (jendela === j) jendela = null; }); }
    const j = jendela; j.n++;
    return new Promise((res) => setTimeout(() => { if (j.n <= kapasitas) res(); /* else: tak pernah dibalas */ }, 0));
  };
  return { antrean, store, send };
}

// Meniru pengaturan useDB: putaran macet → gagal++, putaran bersih → reset.
async function jalankan({ adaptif, putaranMaks, jumlah = 12, kapasitas = 2 }) {
  const sim = buatSimulasi(jumlah, kapasitas);
  let gagal = 0;
  for (let i = 0; i < putaranMaks && sim.antrean.length; i++) {
    const { concurrency } = adaptif ? parameterKirim(gagal) : parameterKirim(0);
    const h = await drainQueue(sim.send, { store: sim.store, concurrency, timeoutMs: 40, terbang: new Map() });
    if (h.stopped) gagal++; else if (h.sent > 0) gagal = 0;
  }
  return sim.antrean.length;
}

test("sinyal lemah: jendela tetap besar → antrean tidak pernah berkurang", async () => {
  assert.equal(await jalankan({ adaptif: false, putaranMaks: 6 }), 12);
});
test("sinyal lemah: jendela mengecil bertahap → seluruh antrean akhirnya terkirim", async () => {
  assert.equal(await jalankan({ adaptif: true, putaranMaks: 6 }), 0);
});
test("sinyal bagus: tidak ada macet → antrean habis dalam 1 putaran dengan jendela normal", async () => {
  assert.equal(await jalankan({ adaptif: true, putaranMaks: 1, jumlah: 12, kapasitas: 50 }), 0);
});
