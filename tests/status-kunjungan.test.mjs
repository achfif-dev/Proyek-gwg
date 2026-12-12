import test from "node:test";
import assert from "node:assert/strict";
import { statusSetelahPenjualan } from "../src/lib/statusKunjungan.js";

test("Toko Tutup + ada penjualan → otomatis jadi Terjual normal (kosong)", () => {
  assert.equal(statusSetelahPenjualan("tutup", true), "");
});
test("Tidak Terjual + ada penjualan → otomatis jadi Terjual normal", () => {
  assert.equal(statusSetelahPenjualan("terjual", true), "");
});
test("tanpa penjualan: status tidak berubah (Tutup / Tidak Terjual tetap)", () => {
  assert.equal(statusSetelahPenjualan("tutup", false), "tutup");
  assert.equal(statusSetelahPenjualan("terjual", false), "terjual");
});
test("Bermasalah dan Isi Manual boleh menyertai penjualan, tidak disentuh", () => {
  assert.equal(statusSetelahPenjualan("masalah", true), "masalah");
  assert.equal(statusSetelahPenjualan("manual", true), "manual");
});
test("kosong/undefined aman", () => {
  assert.equal(statusSetelahPenjualan("", true), "");
  assert.equal(statusSetelahPenjualan(undefined, true), "");
  assert.equal(statusSetelahPenjualan(null, false), "");
});
