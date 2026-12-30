import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { periksaSelisihStok } from "../src/lib/selisihStok.js";

const produk = [{ id: "P1" }];
const kontrol = [{ id: "K1", tokoId: "T1", tanggal: "2026-12-01", stok_P1: 10, status: "disetujui" }];

test("stok yang diubah tanpa catatan terdeteksi", () => {
  const r = periksaSelisihStok({ toko: [{ id: "T1", stok_P1: 4 }], kontrol }, produk, []);
  assert.deepEqual(r.selisih[0].beda, [{ produk: "P1", tercatat: 4, seharusnya: 10 }]);
});
test("Penyesuaian resmi tidak dianggap selisih", () => {
  const penyesuaian = [{ id: "A", tokoId: "T1", tanggal: "2026-12-02", jenis: "Kurang", jumlah_P1: 6 }];
  assert.equal(periksaSelisihStok({ toko: [{ id: "T1", stok_P1: 4 }], kontrol, penyesuaian }, produk, []).selisih.length, 0);
});
test("toko tanpa riwayat dilaporkan terpisah", () => {
  assert.equal(periksaSelisihStok({ toko: [{ id: "T2", stok_P1: 3 }] }, produk, []).tanpaRiwayat.length, 1);
});
test("Rules: Sales tidak membaca seluruh daftar pengguna", () => {
  const r = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v39_kunci_field_tutupbuku.json", import.meta.url), "utf8")).rules.gwg_data.shared.pengguna;
  assert.ok(!r[".read"].includes("'Sales'"));
  assert.ok(r.$penggunaId[".read"].includes("$penggunaId ==="));
});
