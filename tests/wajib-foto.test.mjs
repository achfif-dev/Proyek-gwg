// Wajib foto kunjungan: helper + rules (bebasFoto hanya Admin yang boleh true, pengaturan/foto tervalidasi).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wajibFoto, adaFotoDraft, pengaturanFoto } from "../src/lib/wajibFoto.js";

const dbOn = { pengaturan: [{ id: "foto", wajib: true }] };
const dbOff = { pengaturan: [{ id: "foto", wajib: false }] };

test("wajibFoto: hanya Sales, saklar menyala, tidak dibebaskan, foto aktif", () => {
  assert.equal(wajibFoto(dbOn, { role: "Sales" }, true), true);
  assert.equal(wajibFoto(dbOn, { role: "Sales", bebasFoto: true }, true), false);
  assert.equal(wajibFoto(dbOn, { role: "Admin" }, true), false);
  assert.equal(wajibFoto(dbOn, { role: "Manajer" }, true), false);
  assert.equal(wajibFoto(dbOff, { role: "Sales" }, true), false);
  assert.equal(wajibFoto({}, { role: "Sales" }, true), false);
  assert.equal(wajibFoto(dbOn, null, true), false);
});

test("wajibFoto: Cloudinary belum dikonfigurasi -> tidak mengunci Sales", () => {
  assert.equal(wajibFoto(dbOn, { role: "Sales" }, false), false);
});

test("pengaturanFoto & adaFotoDraft", () => {
  assert.equal(pengaturanFoto(dbOn).wajib, true);
  assert.equal(pengaturanFoto({}), null);
  assert.equal(adaFotoDraft({}), false);
  assert.equal(adaFotoDraft(undefined), false);
  assert.equal(adaFotoDraft({ toko: null }), false);
  assert.equal(adaFotoDraft({ produk: { name: "a.jpg" } }), true);
});

// ── rules v33 ──
const sh = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v33_wajib_foto.json", import.meta.url), "utf8")).rules.gwg_data.shared;
const enc = (e) => e.toLowerCase().replace(/\./g, "_dot_").replace(/@/g, "_at_");
function snap(tree, path = []) {
  const get = () => path.reduce((n, k) => (n == null ? undefined : n[k]), tree);
  return {
    child: (p) => snap(tree, [...path, ...String(p).split("/")]),
    val: () => get() ?? null, exists: () => get() != null,
    isNumber: () => typeof get() === "number", isString: () => typeof get() === "string", isBoolean: () => typeof get() === "boolean",
    hasChildren: (k) => !!get() && typeof get() === "object" && (k || []).every((x) => x in get()),
  };
}
const run = (expr, v) => new Function(...Object.keys(v), `return (${expr});`)(...Object.values(v));
const A = "admin@x.com", S = "sales@x.com";
const root = snap({ gwg_data: { shared: { pengguna: { ["U_" + enc(A)]: { role: "Admin" }, ["U_" + enc(S)]: { role: "Sales" } } } } });
const as = (email, newVal) => ({ auth: { token: { email, email_verified: true } }, root, newData: snap({ v: newVal }, ["v"]) });
const rBebas = sh.pengguna.$penggunaId.bebasFoto[".validate"];

test("rules: bebasFoto=true hanya bisa disetel Admin; false boleh siapa pun", () => {
  assert.equal(run(rBebas, as(A, true)), true);
  assert.equal(run(rBebas, as(S, true)), false);
  assert.equal(run(rBebas, as(S, false)), true);
  assert.equal(run(rBebas, as(A, "ya")), false);
});

test("rules: pengaturan/foto wajib harus boolean", () => {
  const v = sh.pengaturan.foto[".validate"];
  const nd = (o) => ({ newData: snap({ x: o }, ["x"]) });
  assert.equal(run(v, nd({ wajib: true })), true);
  assert.equal(run(v, nd({ wajib: "ya" })), false);
  assert.equal(run(v, nd(null)), true); // hapus diperbolehkan
});
