// Rules v22: Sales hanya boleh menulis toko/{id}/ruteId (pindah rute) bila pengguna.bolehPindahRuteToko === true (diberi Admin) toko ada di wilayahnya DAN rute tujuan di wilayahnya juga;
// flag itu sendiri hanya bisa disetel true oleh Admin.
// Jalankan: node --import ./tests/register.mjs --test tests/rules-pindah-rute-sales.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v22_pindah_rute_sales.json", import.meta.url), "utf8"));
const sh = rules.rules.gwg_data.shared;
String.prototype.matches = function (r) { return r.test(String(this)); };
String.prototype.beginsWith = function (s) { return String(this).startsWith(s); };

const enc = (e) => e.toLowerCase().replace(/\./g, "_dot_").replace(/@/g, "_at_");
function snap(tree, path = []) {
  const get = () => path.reduce((n, k) => (n == null ? undefined : n[k]), tree);
  return {
    child: (p) => snap(tree, [...path, ...String(p).split("/")]),
    val: () => { const v = get(); return v === undefined ? null : v; },
    exists: () => get() !== undefined && get() !== null,
    isNumber: () => typeof get() === "number",
    isString: () => typeof get() === "string",
    isBoolean: () => typeof get() === "boolean",
    hasChildren: () => !!get() && typeof get() === "object" && Object.keys(get()).length > 0,
    parent: () => snap(tree, path.slice(0, -1)),
  };
}
const run = (expr, vars) => { const n = Object.keys(vars); return new Function(...n, `return (${expr});`)(...n.map((k) => vars[k])); };

const SALES = "sales.a@x.com", ADMIN = "admin@x.com";
const tree = (izin, tokoExtra = {}) => ({ gwg_data: { shared: {
  pengguna: {
    ["U_" + enc(SALES)]: { role: "Sales", wilayahId: "W1", email: SALES, ...(izin === undefined ? {} : { bolehPindahRuteToko: izin }) },
    ["U_" + enc(ADMIN)]: { role: "Admin", email: ADMIN },
  },
  toko: { T1: { ruteId: "R1", ...tokoExtra } }, rute: { R1: { wilayahId: "W1" }, R2: { wilayahId: "W2" }, R3: { wilayahId: "W1" } },
} } });
const authDari = (email) => ({ token: { email, email_verified: true } });

const nodeToko = sh.toko["$tokoId"]["$field"];
const tulisRute = (email, izin, ruteBaru, ruteAsal = "R1") => {
  const before = tree(izin, { ruteId: ruteAsal }), after = tree(izin, { ruteId: ruteBaru });
  return run(nodeToko[".write"], { auth: authDari(email), root: snap(before), data: snap(before, ["gwg_data","shared","toko","T1","ruteId"]), newData: snap(after, ["gwg_data","shared","toko","T1","ruteId"]), $tokoId: "T1", $field: "ruteId", now: 1 });
};
const tulisField = (email, izin, field, nilai) => {
  const before = tree(izin), after = tree(izin, { [field]: nilai });
  return run(nodeToko[".write"], { auth: authDari(email), root: snap(before), data: snap(before, ["gwg_data","shared","toko","T1",field]), newData: snap(after, ["gwg_data","shared","toko","T1",field]), $tokoId: "T1", $field: field, now: 1 });
};
const validRute = (nilai) => { const t = tree(true, { ruteId: nilai }); return run(nodeToko[".validate"], { auth: authDari(SALES), root: snap(t), data: snap(tree(true), ["gwg_data","shared","toko","T1","ruteId"]), newData: snap(t, ["gwg_data","shared","toko","T1","ruteId"]), $tokoId: "T1", $field: "ruteId" }); };

test("Sales berizin boleh memindah toko ke rute lain di wilayahnya sendiri", () => assert.equal(tulisRute(SALES, true, "R3"), true));
test("Sales berizin DITOLAK memindah ke rute di wilayah lain", () => assert.equal(tulisRute(SALES, true, "R2"), false));
test("Sales berizin DITOLAK memindah ke rute yang tidak ada", () => assert.equal(tulisRute(SALES, true, "RX"), false));
test("Sales berizin DITOLAK memindah toko yang saat ini di wilayah lain", () => assert.equal(tulisRute(SALES, true, "R3", "R2"), false));
test("Sales TANPA izin (false / belum ada) ditolak", () => {
  assert.equal(tulisRute(SALES, false, "R3"), false);
  assert.equal(tulisRute(SALES, undefined, "R3"), false);
});
test("izin pindah rute tidak membuka field lain (nama/kode tetap ditolak untuk Sales)", () => {
  assert.equal(tulisField(SALES, true, "nama", "Toko Baru"), false);
  assert.equal(tulisField(SALES, true, "kode", "GW-XXX-001"), false);
});
test("Admin boleh memindah ke rute mana pun", () => assert.equal(tulisRute(ADMIN, undefined, "R2"), true));
test("ruteId harus string tidak kosong, maks 100 karakter", () => {
  assert.equal(validRute("R3"), true);
  assert.equal(validRute(""), false);
  assert.equal(validRute(5), false);
  assert.equal(validRute("x".repeat(101)), false);
});

const nodeFlag = sh.pengguna["$penggunaId"]["bolehPindahRuteToko"];
const validFlag = (email, nilai) => { const t = tree(nilai); return run(nodeFlag[".validate"], { auth: authDari(email), root: snap(t), newData: snap(t, ["gwg_data","shared","pengguna","U_" + enc(SALES),"bolehPindahRuteToko"]) }); };
test("Hanya Admin yang bisa menyetel bolehPindahRuteToko = true", () => {
  assert.equal(validFlag(ADMIN, true), true);
  assert.equal(validFlag(SALES, true), false);
  assert.equal(validFlag(SALES, false), true);
});
