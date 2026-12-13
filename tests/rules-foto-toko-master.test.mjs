// Rules v20: Sales hanya boleh menulis toko/{id}/fotoToko bila pengguna.bolehFotoToko === true (diberi Admin);
// flag itu sendiri hanya bisa disetel true oleh Admin.
// Jalankan: node --import ./tests/register.mjs --test tests/rules-foto-toko-master.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v20_foto_toko_master.json", import.meta.url), "utf8"));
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
    ["U_" + enc(SALES)]: { role: "Sales", wilayahId: "W1", email: SALES, ...(izin === undefined ? {} : { bolehFotoToko: izin }) },
    ["U_" + enc(ADMIN)]: { role: "Admin", email: ADMIN },
  },
  toko: { T1: { ruteId: "R1", ...tokoExtra } }, rute: { R1: { wilayahId: "W1" } },
} } });
const authDari = (email) => ({ token: { email, email_verified: true } });

const nodeToko = sh.toko["$tokoId"]["$field"];
const tulisToko = (email, izin, field, nilai) => {
  const before = tree(izin), after = tree(izin, { [field]: nilai });
  return run(nodeToko[".write"], { auth: authDari(email), root: snap(before), data: snap(before, ["gwg_data","shared","toko","T1",field]), newData: snap(after, ["gwg_data","shared","toko","T1",field]), $tokoId: "T1", $field: field, now: 1 });
};
const validToko = (nilai) => { const t = tree(true, { fotoToko: nilai }); return run(nodeToko[".validate"], { auth: authDari(SALES), root: snap(t), data: snap(tree(true), ["gwg_data","shared","toko","T1","fotoToko"]), newData: snap(t, ["gwg_data","shared","toko","T1","fotoToko"]), $tokoId: "T1", $field: "fotoToko" }); };

test("Sales dengan izin boleh menulis fotoToko", () => assert.equal(tulisToko(SALES, true, "fotoToko", "k3f9a1"), true));
test("Sales TANPA izin (false / belum ada) ditolak", () => {
  assert.equal(tulisToko(SALES, false, "fotoToko", "k3f9a1"), false);
  assert.equal(tulisToko(SALES, undefined, "fotoToko", "k3f9a1"), false);
});
test("izin foto tidak membuka field lain (nama tetap ditolak untuk Sales)", () => assert.equal(tulisToko(SALES, true, "nama", "Baru"), false));
test("Menghapus fotoToko (null) mengikuti izin yang sama: Sales berizin boleh, tanpa izin ditolak", () => {
  assert.equal(tulisToko(SALES, true, "fotoToko", null), true);
  assert.equal(tulisToko(SALES, false, "fotoToko", null), false);
});
test("Admin boleh menulis fotoToko", () => assert.equal(tulisToko(ADMIN, undefined, "fotoToko", "k3f9a1"), true));
test("fotoToko hanya menerima token pendek", () => {
  assert.equal(validToko("k3f9a1"), true);
  assert.equal(validToko("https://evil.example/x.jpg"), false);
  assert.equal(validToko(123), false);
});

const nodeFlag = sh.pengguna["$penggunaId"]["bolehFotoToko"];
const validFlag = (email, nilai) => { const t = tree(nilai); return run(nodeFlag[".validate"], { auth: authDari(email), root: snap(t), newData: snap(t, ["gwg_data","shared","pengguna","U_" + enc(SALES),"bolehFotoToko"]) }); };
test("Hanya Admin yang bisa menyetel bolehFotoToko = true", () => {
  assert.equal(validFlag(ADMIN, true), true);
  assert.equal(validFlag(SALES, true), false);
  assert.equal(validFlag(SALES, false), true);
});
