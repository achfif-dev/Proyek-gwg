import test from "node:test";
import assert from "node:assert/strict";
import { jalankanRestore, periksaIsiFile } from "../src/lib/backupRestore.js";

// Firebase tiruan: mencatat semua path yang ditulis.
function fbTiruan(server = {}) {
  const tulis = {};
  return { tulis, rtdb: {}, ref: (_, p) => p.replace(/^[a-z]+_data\/shared\//, ""),
    get: async (p) => ({ val: () => server[p] ?? null }),
    set: async (p, v) => { tulis[p] = v; } };
}
const server = { penyesuaian: { P1: { id: "P1" } }, hutangPiutang: { H1: { id: "H1" } } };

test("file unggahan: tabel yang tidak ada di file tidak disentuh", async () => {
  const fb = fbTiruan(server);
  const { data, ok, tidakAda } = periksaIsiFile({ toko: [{ id: "T1" }] });
  assert.ok(ok);
  assert.ok(tidakAda.includes("penyesuaian"));
  assert.ok((await jalankanRestore(fb, data, { hanyaYangAda: true })).ok);
  assert.deepEqual(Object.keys(fb.tulis), ["toko"]);
});

test("file unggahan: tabel kosong yang eksplisit tetap direkonsiliasi", async () => {
  const fb = fbTiruan(server);
  await jalankanRestore(fb, { toko: [{ id: "T1" }], penyesuaian: [] }, { hanyaYangAda: true });
  assert.equal(fb.tulis["penyesuaian/P1"], null);
  assert.ok(!("hutangPiutang/H1" in fb.tulis));
});

test("file rusak atau kosong ditolak", () => {
  assert.equal(periksaIsiFile({ toko: "abc" }).ok, false);
  assert.equal(periksaIsiFile({ toko: [{ nama: "tanpa id" }] }).ok, false);
  assert.equal(periksaIsiFile({ toko: [] }).ok, false);
  assert.equal(periksaIsiFile({}).ok, false);
});
