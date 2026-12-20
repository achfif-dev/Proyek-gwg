import test from "node:test";
import assert from "node:assert/strict";
import { tahunBelumDimuat, tahunSebelumnyaOtomatis, tahunDiPeriode } from "../src/lib/tahunKontrol.js";

test("tahunBelumDimuat: ada di cloud, belum dimuat, belum diarsipkan", () => {
  assert.deepEqual(tahunBelumDimuat(["2026", "2027"], ["2027"], []), ["2026"]);
  assert.deepEqual(tahunBelumDimuat(["2025", "2026", "2027"], ["2027"], ["2025"]), ["2026"]);
  assert.deepEqual(tahunBelumDimuat(["2027"], ["2027"], []), []);
  assert.deepEqual(tahunBelumDimuat(undefined, undefined, undefined), []);
});

test("tahunSebelumnyaOtomatis: hanya Admin/Manajer, Januari-Maret, bila tahun lalu ada & belum dimuat", () => {
  const dasar = { isManajer: true, available: ["2026", "2027"], loaded: ["2027"], archived: [] };
  assert.equal(tahunSebelumnyaOtomatis({ ...dasar, now: new Date(2027, 0, 1) }), "2026");
  assert.equal(tahunSebelumnyaOtomatis({ ...dasar, now: new Date(2027, 2, 31) }), "2026");
  assert.equal(tahunSebelumnyaOtomatis({ ...dasar, now: new Date(2027, 3, 1) }), null);   // April: berhenti
  assert.equal(tahunSebelumnyaOtomatis({ ...dasar, isManajer: false, now: new Date(2027, 0, 5) }), null); // Sales
  assert.equal(tahunSebelumnyaOtomatis({ ...dasar, loaded: ["2026", "2027"], now: new Date(2027, 0, 5) }), null);
  assert.equal(tahunSebelumnyaOtomatis({ ...dasar, archived: ["2026"], now: new Date(2027, 0, 5) }), null);
  assert.equal(tahunSebelumnyaOtomatis({ ...dasar, available: ["2027"], now: new Date(2027, 0, 5) }), null); // tak ada datanya
  // Desember 2026 (kondisi sekarang): tahun berjalan sudah dimuat, tak ada yang perlu dimuat
  assert.equal(tahunSebelumnyaOtomatis({ isManajer: true, available: ["2026"], loaded: ["2026"], archived: [], now: new Date(2026, 11, 21) }), null);
});

test("tahunDiPeriode: irisan periode dengan tahun", () => {
  assert.deepEqual(tahunDiPeriode(["2026", "2027"], "2026-12-01", "2026-12-31"), ["2026"]);
  assert.deepEqual(tahunDiPeriode(["2026", "2027"], "2026-12-15", "2027-01-15"), ["2026", "2027"]);
  assert.deepEqual(tahunDiPeriode(["2026"], "2027-01-01", "2027-01-31"), []);
  assert.deepEqual(tahunDiPeriode(["2026"], "", ""), []);
});
