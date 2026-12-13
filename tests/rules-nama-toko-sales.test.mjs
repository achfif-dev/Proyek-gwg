// Rules v21: Sales hanya boleh menulis toko/{id}/nama bila pengguna.bolehUbahNamaToko === true (diberi Admin) dan toko ada di wilayahnya;
// flag itu sendiri hanya bisa disetel true oleh Admin.
// Jalankan: node --import ./tests/register.mjs --test tests/rules-nama-toko-sales.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v21_nama_toko_sales.json", import.meta.url), "utf8"));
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
    ["U_" + enc(SALES)]: { role: "Sales", wilayahId: "W1", email: SALES, ...(izin === undefined ? {} : { bolehUbahNamaToko: izin }) },
    ["U_" + enc(ADMIN)]: { role: "Admin", email: ADMIN },
  },
  toko: { T1: { ruteId: "R1", ...tokoExtra } }, rute: { R1: { wilayahId: "W1" }, R2: { wilayahId: "W2" } },
} } });
const authDari = (email) => ({ token: { email, email_verified: true } });

const nodeToko = sh.toko["$tokoId"]["$field"];
const tulisToko = (email, izin, field, nilai, ruteToko = "R1") => {
  const before = tree(izin, { ruteId: ruteToko }), after = tree(izin, { ruteId: ruteToko, [field]: nilai });
  return run(nodeToko[".write"], { auth: authDari(email), root: snap(before), data: snap(before, ["gwg_data","shared","toko","T1",field]), newData: snap(after, ["gwg_data","shared","toko","T1",field]), $tokoId: "T1", $field: field, now: 1 });
};
const validNama = (nilai) => { const t = tree(true, { nama: nilai }); return run(nodeToko[".validate"], { auth: authDari(SALES), root: snap(t), data: snap(tree(true), ["gwg_data","shared","toko","T1","nama"]), newData: snap(t, ["gwg_data","shared","toko","T1","nama"]), $tokoId: "T1", $field: "nama" }); };

test("Sales dengan izin boleh menulis nama toko di wilayahnya", () => assert.equal(tulisToko(SALES, true, "nama", "Toko Baru"), true));
test("Sales TANPA izin (false / belum ada) ditolak", () => {
  assert.equal(tulisToko(SALES, false, "nama", "Toko Baru"), false);
  assert.equal(tulisToko(SALES, undefined, "nama", "Toko Baru"), false);
});
test("Sales dengan izin ditolak untuk toko di wilayah lain", () => assert.equal(tulisToko(SALES, true, "nama", "Toko Baru", "R2"), false));
test("izin nama tidak membuka field lain (ruteId/kode tetap ditolak untuk Sales)", () => {
  assert.equal(tulisToko(SALES, true, "ruteId", "R2"), false);
  assert.equal(tulisToko(SALES, true, "kode", "GW-XXX-001"), false);
});
test("Admin boleh menulis nama toko", () => assert.equal(tulisToko(ADMIN, undefined, "nama", "Toko Baru"), true));
test("nama toko harus string tidak kosong, maks 200 karakter", () => {
  assert.equal(validNama("Toko Barokah"), true);
  assert.equal(validNama(""), false);
  assert.equal(validNama(123), false);
  assert.equal(validNama("x".repeat(201)), false);
});

const nodeFlag = sh.pengguna["$penggunaId"]["bolehUbahNamaToko"];
const validFlag = (email, nilai) => { const t = tree(nilai); return run(nodeFlag[".validate"], { auth: authDari(email), root: snap(t), newData: snap(t, ["gwg_data","shared","pengguna","U_" + enc(SALES),"bolehUbahNamaToko"]) }); };
test("Hanya Admin yang bisa menyetel bolehUbahNamaToko = true", () => {
  assert.equal(validFlag(ADMIN, true), true);
  assert.equal(validFlag(SALES, true), false);
  assert.equal(validFlag(SALES, false), true);
});
