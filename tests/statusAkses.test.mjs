import test from "node:test";
import assert from "node:assert/strict";
import { perluBannerAkses, baruDiberiRole } from "../src/lib/statusAkses.js";

test("Sales: daftar pengguna ditolak tetapi data terbaca, tanpa banner", () => {
  assert.equal(perluBannerAkses({ status: "terbatas", bolehData: true }, false), false);
});
test("akun tanpa akses tetap diberi banner", () => {
  assert.equal(perluBannerAkses({ status: "terbatas", bolehData: false }, false), true);
});
test("jaringan tidak pasti atau masih dicek, tanpa banner", () => {
  assert.equal(perluBannerAkses({ status: "terbatas", bolehData: null }, false), false);
  assert.equal(perluBannerAkses({ status: "cek" }, false), false);
});
test("Super Admin yang ditolak tetap diperingatkan", () => {
  assert.equal(perluBannerAkses({ status: "terbatas", bolehData: true }, true), true);
});
test("muat ulang hanya saat role berubah menjadi role kerja", () => {
  assert.equal(baruDiberiRole("Viewer", "Sales"), true);
  assert.equal(baruDiberiRole(undefined, "Sales"), true);
  assert.equal(baruDiberiRole("Sales", "Sales"), false);
  assert.equal(baruDiberiRole("Viewer", "Viewer"), false);
});
