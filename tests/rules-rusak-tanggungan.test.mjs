// Rules v30: pilihan "produk rusak dibayar toko/sales" hanya bisa ditetapkan Admin/Manajer.
// Jalankan: node --import ./tests/register.mjs --test tests/rules-rusak-tanggungan.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v30_rusak_tanggungan.json", import.meta.url), "utf8"));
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
    isBoolean: () => typeof get() === "boolean",
    hasChildren: () => !!get() && typeof get() === "object" && Object.keys(get()).length > 0,
    parent: () => snap(tree, path.slice(0, -1)),
  };
}
const run = (expr, vars) => { const n = Object.keys(vars); return new Function(...n, `return (${expr});`)(...n.map((k) => vars[k])); };

const NOW = 1_800_000_000_000, SALES = "sales.a@x.com", ADMIN = "admin.a@x.com", MGR = "mgr.a@x.com", ID = "2026-09-T1-abc";
const P = ["gwg_data", "shared", "kontrol", "2026", ID];
const dasar = { id: ID, tokoId: "T1", status: "disetujui", createdBy: SALES, createdAt: NOW - 1000, tanggal: "2026-09-10" };
const tree = (rec) => ({ gwg_data: { shared: {
  pengguna: {
    ["U_" + enc(SALES)]: { role: "Sales", wilayahId: "W1", email: SALES },
    ["U_" + enc(ADMIN)]: { role: "Admin", email: ADMIN },
    ["U_" + enc(MGR)]: { role: "Manajer", email: MGR },
  },
  toko: { T1: { ruteId: "R1" } }, rute: { R1: { wilayahId: "W1" } },
  kontrol: { 2026: rec === undefined ? {} : { [ID]: rec } },
} } });
const auth = (email) => ({ token: { email, email_verified: true } });
const vars = (email, lama, baru, path) => ({ auth: auth(email), root: snap(tree(lama)), data: snap(tree(lama), path), newData: snap(tree(baru), path),
  now: NOW, $tahun: "2026", $id: ID, $field: path[path.length - 1] });

const cekField = (email, field, nilaiLama, nilaiBaru) => {
  const lama = nilaiLama === undefined ? { ...dasar } : { ...dasar, [field]: nilaiLama };
  const baru = { ...dasar, [field]: nilaiBaru };
  return !!run(node["$field"][".validate"], vars(email, lama, baru, [...P, field]));
};
const cekRecord = (email, lama, baru) => !!run(node[".validate"], vars(email, lama, baru, P));

test("Admin dan Manajer boleh menetapkan dibayar toko/sales", () => {
  for (const e of [ADMIN, MGR]) for (const v of ["tidak", "toko", "sales"]) assert.equal(cekField(e, "rusakTanggungan", undefined, v), true);
});

test("Sales tidak boleh menetapkan dibayar, hanya 'tidak' pada entri baru", () => {
  assert.equal(cekField(SALES, "rusakTanggungan", undefined, "toko"), false);
  assert.equal(cekField(SALES, "rusakTanggungan", undefined, "sales"), false);
  assert.equal(cekField(SALES, "rusakTanggungan", undefined, "tidak"), true);
});

test("Sales tidak boleh mengubah pilihan yang sudah ditetapkan, tetapi menulis ulang nilai yang sama tidak ditolak", () => {
  assert.equal(cekField(SALES, "rusakTanggungan", "toko", "tidak"), false);
  assert.equal(cekField(SALES, "rusakTanggungan", "toko", "sales"), false);
  assert.equal(cekField(SALES, "rusakTanggungan", "toko", "toko"), true);
});

test("nilai di luar tidak/toko/sales ditolak untuk siapa pun", () => {
  for (const e of [SALES, ADMIN]) assert.equal(cekField(e, "rusakTanggungan", undefined, "gratis"), false);
});

test("rusakPiutangId hanya bisa diubah Admin/Manajer", () => {
  assert.equal(cekField(ADMIN, "rusakPiutangId", undefined, "HPR-1"), true);
  assert.equal(cekField(SALES, "rusakPiutangId", undefined, "HPR-1"), false);
  assert.equal(cekField(SALES, "rusakPiutangId", "HPR-1", "HPR-1"), true);
});

test("Sales tidak bisa menghapus pilihan lewat pengosongan field", () => {
  const lama = { ...dasar, rusakTanggungan: "toko", rusakPiutangId: "HPR-1" };
  assert.equal(cekRecord(SALES, lama, { ...dasar }), false);
  assert.equal(cekRecord(SALES, lama, { ...dasar, rusakTanggungan: "toko" }), false); // piutangId ikut hilang
  assert.equal(cekRecord(SALES, lama, { ...lama }), true);
  assert.equal(cekRecord(ADMIN, lama, { ...dasar }), true);
  // entri tanpa pilihan (atau 'tidak') tetap bebas diedit Sales
  assert.equal(cekRecord(SALES, { ...dasar }, { ...dasar, catatan: "x" }), true);
  assert.equal(cekRecord(SALES, { ...dasar, rusakTanggungan: "tidak" }, { ...dasar }), true);
});
