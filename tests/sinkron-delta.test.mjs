import test from "node:test";
import assert from "node:assert/strict";
import { tandaUntuk, perluPenuh, terapkanUbah, pasangDelta, PENUH_TIAP_MS, MARGIN_MS } from "../src/lib/sinkronDelta.js";

test("penanda hanya untuk toko & kontrol", () => {
  assert.equal(tandaUntuk("toko/T1/nama", true), "_ubah/toko/T1");
  assert.equal(tandaUntuk("kontrol/2026/K1", true), "_ubah/kontrol_2026/K1");
  assert.equal(tandaUntuk("rute/R1", true), null);
  assert.equal(tandaUntuk("toko/T1", false), null);
});
test("kapan unduh penuh", () => {
  const state = { v: 2, epoch: 1, penuhAt: 1000 };
  const dasar = { state, epoch: 1, jumlahLokal: 5, sekarang: 2000 };
  assert.equal(perluPenuh(dasar), false);
  for (const beda of [{ state: null }, { epoch: 2 }, { jumlahLokal: 0 }, { sekarang: 1001 + PENUH_TIAP_MS }])
    assert.equal(perluPenuh({ ...dasar, ...beda }), true);
});
test("hapus & ubah diterapkan", () => {
  assert.deepEqual(terapkanUbah([{ id: "a" }, { id: "b" }], { a: null, c: { id: "c" } }).map((r) => r.id), ["b", "c"]);
});

function palsu(data, penanda) {
  const tulisan = [], unduh = [];
  const fb = {
    db: {}, ref: (_, p) => p, query: (p, _o, s) => ({ p, s }), orderByValue: () => 0, startAt: (v) => v,
    onValue: (p, cb) => {
      let v;
      if (p.p) v = Object.fromEntries(Object.entries(penanda).filter(([, t]) => t >= p.s));
      else if (p.endsWith("serverTimeOffset")) v = data.geser ?? 0;
      else { unduh.push(p); v = data[p] ?? null; }
      setTimeout(() => cb({ val: () => v }));
    },
    onChildAdded: (q, cb) => { for (const [k, v] of Object.entries(penanda)) if (v >= q.s) setTimeout(() => cb({ key: k, val: () => v })); return () => {}; },
    onChildChanged: () => () => {},
  };
  return { fb, tulisan, unduh };
}
const jalan = async (p, state, jumlah) => {
  const terapan = [], simpan = [];
  const stop = pasangDelta({ fb: p.fb, base: "s", path: "toko", tanda: "toko", epoch: 0,
    simpanan: { baca: async () => state, tulis: async (v) => simpan.push(v) }, jumlahLokal: () => jumlah,
    terlindung: async () => new Set(["antre"]), terapkan: async (x) => terapan.push(x), siap: () => {},
    galat: (e) => { throw e; }, sekarang: () => 1_000_000 });
  await new Promise((r) => setTimeout(r, 450)); stop();
  return { terapan, simpan };
};
test("delta hanya mengambil yang berubah; hapus terbawa; antrean dilindungi; kursor maju", async () => {
  const p = palsu({ "s/toko/baru": { id: "baru" }, "s/toko/antre": { id: "antre" } }, { lama: 10, baru: 900_000, hapus: 900_001, antre: 900_002 });
  const r = await jalan(p, { v: 2, epoch: 0, kursor: 500_000, penuhAt: 999_000 }, 3);
  assert.deepEqual(p.unduh.sort(), ["s/toko/antre", "s/toko/baru", "s/toko/hapus"]);
  assert.deepEqual(r.terapan[0].data, { baru: { id: "baru" }, hapus: null });
  assert.equal(r.simpan.at(-1).kursor, 900_001 - MARGIN_MS);
});
test("tanpa kursor → unduh penuh sekali", async () => {
  const p = palsu({ "s/toko": { a: { id: "a" } } }, {});
  const r = await jalan(p, null, 0);
  assert.equal(r.terapan[0].penuh, true);
  assert.equal(r.simpan[0].kursor, 1_000_000 - MARGIN_MS);
});
test("kursor memakai jam server, bukan jam HP", async () => {
  const r = await jalan(palsu({ geser: -600_000, "s/toko": {} }, {}), null, 0);
  assert.equal(r.simpan[0].kursor, 400_000 - MARGIN_MS);
});

test("sinyal lemah: unduh ulang berkala ditunda, epoch tetap memaksa", async () => {
  const { sinyalLemah } = await import("../src/lib/sinkronDelta.js");
  assert.equal(sinyalLemah({ effectiveType: "3g" }), true);
  assert.equal(sinyalLemah({ effectiveType: "4g", downlink: 10 }), false);
  const a = { state: { v: 2, epoch: 1, penuhAt: 0 }, epoch: 1, jumlahLokal: 1, sekarang: 8 * 86400000 };
  assert.equal(perluPenuh({ ...a, lemah: false }), true);
  assert.equal(perluPenuh({ ...a, lemah: true }), false);
  assert.equal(perluPenuh({ ...a, lemah: true, epoch: 2 }), true);
});
