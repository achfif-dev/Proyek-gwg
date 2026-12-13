import test from "node:test";
import assert from "node:assert/strict";
import { metaFotoKontrol, metaFotoToko, publicIdFoto } from "../src/lib/fotoKunjungan.js";

test("foto kontrol: folder & tag per bulan, terpisah dari master toko", () => {
  const m = metaFotoKontrol("2026-12-T1000-mxm2p14c99f1m");
  assert.equal(m.assetFolder, "gwg/kontrol/2026-12");
  assert.equal(m.tags, "foto-kontrol,kontrol-2026-12");
  const t = metaFotoToko();
  assert.equal(t.assetFolder, "gwg/master-toko");
  assert.equal(t.tags, "foto-toko-master");
  assert.ok(!t.tags.includes("foto-kontrol"));
});

test("public ID foto kontrol tidak berubah (foto lama tetap terbuka)", () => {
  assert.equal(publicIdFoto("2026-12-T1000-abc", "toko", "tok123"), "gwg/2026/2026-12-T1000-abc_toko_tok123");
});
