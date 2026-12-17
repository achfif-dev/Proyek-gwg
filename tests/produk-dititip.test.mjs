import test from "node:test";
import assert from "node:assert/strict";
import { produkDititip } from "../src/lib/produkDititip.js";

const P = [{ id: "A" }, { id: "B" }, { id: "C" }];
const ids = (...a) => produkDititip(P, ...a).map(p => p.id);

test("hanya produk dititipkan, berstok, tercatat, atau ditambahkan", () => {
  assert.deepEqual(ids(null), []);
  assert.deepEqual(ids({}), []);
  assert.deepEqual(ids({ produk_A: true, stok_B: 3 }), ["A", "B"]);
  assert.deepEqual(ids({}, { rusak_C: 1 }), ["C"]);
  assert.deepEqual(ids({ produk_A: true }, null, ["C"]), ["A", "C"]);
});
