import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { TABEL_TERBATAS, catatGalat, hapusGalat, pilihGalat } from "../src/lib/galatBaca.js";

const DITOLAK = "permission_denied: Client doesn't have permission";
const semua = TABEL_TERBATAS.reduce((p, t) => catatGalat(p, t, DITOLAK), {});

test("Sales dan Viewer: penolakan tabel terbatas bukan Gagal sync", () => {
  assert.equal(pilihGalat(semua, { role: "Sales" }), null);
  assert.equal(pilihGalat(semua, { role: "Viewer" }), null);
  assert.equal(pilihGalat(catatGalat({}, "jurnalUmum/2026", DITOLAK), { role: "Sales" }), null);
});

test("Admin, Manajer, Super Admin: penolakan tetap tampil", () => {
  for (const o of [{ role: "Admin" }, { role: "Manajer" }, { superAdmin: true }]) {
    assert.ok(pilihGalat(semua, o));
  }
});

test("Sales: galat asli tetap tampil walau ada penolakan yang wajar", () => {
  assert.match(pilihGalat(catatGalat(semua, "toko", DITOLAK), { role: "Sales" }), /^toko:/);
  assert.match(pilihGalat(catatGalat(semua, "kasTransaksi", "network error"), { role: "Sales" }), /network/);
});

test("pulihnya satu tabel tidak menghapus galat tabel lain", () => {
  const p = catatGalat(catatGalat({}, "toko", "a"), "rute", "b");
  assert.deepEqual(hapusGalat(p, "toko"), { rute: "b" });
});

test("daftar tabel terbatas cocok dengan Rules: Sales memang tak boleh membaca", () => {
  const rules = JSON.parse(fs.readFileSync(new URL("../firebase-rules/database_rules_v39_kunci_field_tutupbuku.json", import.meta.url))).rules;
  const shared = rules.gwg_data.shared;
  const terbatas = Object.keys(shared).filter((k) => shared[k][".read"] && !shared[k][".read"].includes("'Sales'"));
  assert.deepEqual(terbatas.filter((k) => !["produkHpp", "_migratedV3", "deletedUsers"].includes(k)).sort(), [...TABEL_TERBATAS].sort());
});
