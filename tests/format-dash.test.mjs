import test from "node:test";
import assert from "node:assert/strict";
import { fmtDash, fmtRpDash, nilaiInput, fmt } from "../src/lib/format.js";

test("fmtDash: nol/kosong → '-', selain itu format angka id-ID", () => {
  for (const v of [0, "0", "", null, undefined]) assert.equal(fmtDash(v), "-");
  assert.equal(fmtDash(24), "24");
  assert.equal(fmtDash(1500), fmt(1500));
});

test("fmtRpDash: nol → '-', selain itu Rp …", () => {
  assert.equal(fmtRpDash(0), "-");
  assert.equal(fmtRpDash(8000), "Rp " + fmt(8000));
});

test("nilaiInput: nol/kosong → '' (kolom tampil kosong, mengetik 5 tidak jadi 05)", () => {
  for (const v of [0, "0", "", null, undefined]) assert.equal(nilaiInput(v), "");
  assert.equal(nilaiInput(5), 5);
  assert.equal(nilaiInput("12"), "12");
});
