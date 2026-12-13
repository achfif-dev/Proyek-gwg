// Rules v19: field foto_* pada record kontrol hanya menerima token pendek [a-z0-9]{4,12}.
// Jalankan: node --import ./tests/register.mjs --test tests/rules-foto-kunjungan.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v19_foto_kunjungan.json", import.meta.url), "utf8"));
const node = rules.rules.gwg_data.shared.kontrol["$tahun"]["$id"];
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
    parent: () => snap(tree, path.slice(0, -1)),
  };
}
const run = (expr, vars) => { const n = Object.keys(vars); return new Function(...n, `return (${expr});`)(...n.map((k) => vars[k])); };

const NOW = 1_800_000_000_000, SALES = "sales.a@x.com", ID = "2026-09-T1-abc";
const tree = (extra) => ({ gwg_data: { shared: {
  pengguna: { ["U_" + enc(SALES)]: { role: "Sales", wilayahId: "W1", email: SALES } },
  toko: { T1: { ruteId: "R1" } }, rute: { R1: { wilayahId: "W1" } },
  kontrol: { 2026: { [ID]: { id: ID, tokoId: "T1", status: "disetujui", ...extra } } },
} } });
const auth = { token: { email: SALES, email_verified: true } };
const P = ["gwg_data", "shared", "kontrol", "2026", ID];
const cek = (field, nilai) => {
  const t = tree({ [field]: nilai });
  return run(node["$field"][".validate"], { auth, root: snap(t), data: snap(tree({}), [...P, field]), newData: snap(t, [...P, field]), now: NOW, $tahun: "2026", $id: ID, $field: field });
};

test("token foto valid diterima untuk 3 slot", () => {
  for (const f of ["foto_toko", "foto_produk", "foto_etalase"]) assert.equal(cek(f, "k3f9a1"), true, f);
});
test("URL / string panjang / karakter aneh ditolak", () => {
  assert.equal(cek("foto_toko", "https://evil.example/x.jpg"), false);
  assert.equal(cek("foto_toko", "ABCDEF"), false);
  assert.equal(cek("foto_toko", "a".repeat(40)), false);
  assert.equal(cek("foto_toko", "ab"), false);
});
test("bukan string (angka/objek) ditolak", () => {
  assert.equal(cek("foto_toko", 12345), false);
});
test("slot di luar toko/produk/etalase ditolak", () => {
  assert.equal(cek("foto_lain", "k3f9a1"), false);
});
test("field lama tidak terpengaruh (mis. catatan tetap bebas)", () => {
  assert.equal(cek("catatan", "bebas apa saja"), true);
});
