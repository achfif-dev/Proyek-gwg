import test from "node:test";
import assert from "node:assert/strict";
import { akuntansiAktif, akuntansiBerlaku, tanggalMulaiAkuntansi, SECTION_AKUNTANSI } from "../src/lib/akuntansiAktif.js";

const dbDengan = (isi) => ({ pengaturan: [{ id: "akuntansi", ...isi }] });

test("bawaan MATI: tidak ada pengaturan / belum termuat / kosong / format salah", () => {
  for (const db of [undefined, {}, { pengaturan: [] }, dbDengan({ mulai: "" }), dbDengan({ mulai: "2027-1-1" }), dbDengan({ mulai: 20270101 }), { pengaturan: [{ id: "foto", wajib: true }] }]) {
    assert.equal(akuntansiAktif(db), false);
    assert.equal(akuntansiBerlaku(db, "2027-06-01"), false);
  }
});

test("hidup: hanya transaksi bertanggal >= mulai yang berlaku", () => {
  const db = dbDengan({ mulai: "2027-01-01" });
  assert.equal(akuntansiAktif(db), true);
  assert.equal(tanggalMulaiAkuntansi(db), "2027-01-01");
  assert.equal(akuntansiBerlaku(db, "2026-12-31"), false);
  assert.equal(akuntansiBerlaku(db, "2027-01-01"), true);
  assert.equal(akuntansiBerlaku(db, "2027-03-15"), true);
});

test("section khusus akuntansi tidak mencakup Hutang/Piutang, Stock Opname, Gudang", () => {
  for (const k of ["hutangpiutang", "stok", "gudang"]) assert.ok(!SECTION_AKUNTANSI.includes(k));
  for (const k of ["kas", "neraca", "tutupbuku", "jurnalpembuka"]) assert.ok(SECTION_AKUNTANSI.includes(k));
});
