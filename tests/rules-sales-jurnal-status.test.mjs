// Sales tidak boleh menulis jurnal, dan tidak boleh menonaktifkan toko tanpa izin langsungDisetujui.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const shared = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v37_sales_jurnal_status.json", import.meta.url), "utf8")).rules.gwg_data.shared;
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
    hasChildren: () => !!get() && typeof get() === "object" && Object.keys(get()).length > 0,
    hasChild: (k) => { const v = get(); return !!v && typeof v === "object" && v[k] !== undefined && v[k] !== null; },
    parent: () => snap(tree, path.slice(0, -1)),
  };
}
const run = (expr, vars) => { const n = Object.keys(vars); return new Function(...n, `return (${expr});`)(...n.map((k) => vars[k])); };
const pengguna = {
  ["U_" + enc("adm@x.com")]: { role: "Admin" },
  ["U_" + enc("s@x.com")]: { role: "Sales", wilayahId: "W1" },
  ["U_" + enc("bebas@x.com")]: { role: "Sales", wilayahId: "W1", langsungDisetujui: true },
};
const root = { gwg_data: { shared: { pengguna, rute: { R1: { wilayahId: "W1" } }, toko: { T1: { ruteId: "R1" } } } } };
const jalan = (expr, email, lama, baru, $field) => {
  const vars = { auth: { token: { email, email_verified: true } }, root: snap(root), data: snap(lama === undefined ? {} : { v: lama }, ["v"]),
    newData: snap(baru === undefined ? {} : { v: baru }, ["v"]), now: 1800000000000, $tokoId: "T1", $field };
  return new Function(...Object.keys(vars), `return (${expr});`)(...Object.values(vars));
};

test("jurnal: hanya Admin/Manajer", () => {
  const w = shared.jurnalUmum.$tahun.$id[".write"];
  assert.equal(jalan(w, "s@x.com", undefined, { x: 1 }), false);
  assert.equal(jalan(w, "bebas@x.com", undefined, { x: 1 }), false);
  assert.equal(jalan(w, "adm@x.com", undefined, { x: 1 }), true);
});

test("status toko oleh Sales", () => {
  const w = shared.toko.$tokoId.$field[".write"];
  const s = (email, lama, baru) => jalan(w, email, lama, baru, "status");
  assert.equal(s("s@x.com", "Aktif", "Non-Aktif"), false);
  assert.equal(s("s@x.com", "Non-Aktif", "Aktif"), false);
  assert.equal(s("s@x.com", "Baru", "Aktif"), true);
  assert.equal(s("s@x.com", "Aktif", undefined), false);
  assert.equal(s("s@x.com", "Aktif", "Aktif"), true);
  assert.equal(s("bebas@x.com", "Aktif", "Non-Aktif"), true);
  assert.equal(s("adm@x.com", "Aktif", "Non-Aktif"), true);
});
