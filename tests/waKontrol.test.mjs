import { test } from "node:test";
import assert from "node:assert/strict";
import { bolehKirimWa, teksWaKontrol } from "../src/lib/waKontrol.js";

test("hanya entri yang sudah berlaku", () => {
  assert.equal(bolehKirimWa({ status: "disetujui" }), true);
  assert.equal(bolehKirimWa({}), true);
  assert.equal(bolehKirimWa({ status: "menunggu" }), false);
  assert.equal(bolehKirimWa({ status: "ditolak" }), false);
});

test("teks memuat produk terisi, revenue, dan setoran nol", () => {
  const teks = teksWaKontrol(
    { tokoNama: "Toko A", tanggal: "2026-12-25", stok_P1: 10, terjual_P1: 3, totalRev: 36000, nominalDisetor: 0 },
    [{ id: "P1", nama: "Roll On" }, { id: "P2", nama: "B35" }]);
  assert.match(teks, /Roll On: stok 10, terjual 3/);
  assert.doesNotMatch(teks, /B35/);
  assert.match(teks, /36\.000/);
  assert.match(teks, /Setoran: Rp 0/);
});
