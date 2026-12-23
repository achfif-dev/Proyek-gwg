import test from "node:test";
import assert from "node:assert/strict";
import { pasangDelta, MARGIN_MS } from "../src/lib/sinkronDelta.js";

test("penanda lokal yang belum terkirim tidak memajukan kursor", async () => {
  const H = 3600000, T0 = 1e12;
  let listener, state = { v: 2, epoch: 0, kursor: T0, penuhAt: T0 };
  const fb = {
    ref: (_, p) => ({ p }), query: (r) => ({ ...r, q: true }), orderByValue: () => 0, startAt: () => 0,
    onValue: (r, cb) => { const v = r.p === ".info/serverTimeOffset" ? 0 : r.q ? {} : { id: "x" }; queueMicrotask(() => cb({ val: () => v })); },
    onChildAdded: (_, cb) => { listener = cb; return () => {}; }, onChildChanged: () => () => {},
  };
  const antre = new Set(["Z"]);
  const stop = pasangDelta({ fb, base: "s", path: "toko", tanda: "toko", epoch: 0, sekarang: () => T0 + 3 * H, jumlahLokal: () => 1,
    terlindung: async () => antre, terapkan: async () => {}, siap: () => {}, galat: assert.fail,
    simpanan: { baca: async () => state, tulis: async (v) => { state = v; } } });
  const kirim = async (key, t) => { listener({ key, val: () => t }); await new Promise((r) => setTimeout(r, 400)); };
  await new Promise((r) => setTimeout(r, 50));
  await kirim("Z", T0 + 3 * H);
  assert.equal(state.kursor, T0);
  await kirim("B", T0 + 5 * H);                 // id lain tidak boleh melompati Z yang tertahan
  assert.equal(state.kursor, T0 + 3 * H - 1);
  antre.clear(); await kirim("Z", T0 + 6 * H);   // Z sudah diterima server
  assert.equal(state.kursor, T0 + 6 * H - MARGIN_MS);
  stop();
});
