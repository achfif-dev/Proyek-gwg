// Rules v30/v31: pilihan "produk rusak dibayar toko/sales" hanya bisa ditetapkan Admin/Manajer.
// Jalankan: node --import ./tests/register.mjs --test tests/rules-rusak-tanggungan.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v31_izin_rusak_sales.json", import.meta.url), "utf8"));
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
let IZIN = false; // pengguna.bolehTentukanRusak milik SALES
const tree = (rec) => ({ gwg_data: { shared: {
  pengguna: {
    ["U_" + enc(SALES)]: { role: "Sales", wilayahId: "W1", email: SALES, ...(IZIN ? { bolehTentukanRusak: true } : {}) },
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

// ── Izin per Sales: pengguna.bolehTentukanRusak (Rules v31) ──────────────────────────────
const menunggu = { ...dasar, status: "menunggu" };
const cekFieldDi = (email, rec, field, nilaiBaru) => !!run(node["$field"][".validate"], vars(email, rec, { ...rec, [field]: nilaiBaru }, [...P, field]));
// Entri BARU: belum ada di database sama sekali (data.parent() tidak ada).
const cekFieldBaru = (email, field, nilaiBaru) => !!run(node["$field"][".validate"], vars(email, undefined, { ...menunggu, [field]: nilaiBaru }, [...P, field]));
const cekBaru = (email, baru) => !!run(node[".validate"], vars(email, undefined, baru, P));

test("tanpa izin: Sales tetap tidak bisa mengajukan dibayar (perilaku v30 tidak berubah)", () => {
  IZIN = false;
  assert.equal(cekField(SALES, "rusakTanggungan", undefined, "toko"), false);
  assert.equal(cekFieldDi(SALES, menunggu, "rusakTanggungan", "toko"), false);
});

test("dengan izin: Sales boleh mengajukan toko/sales pada entri baru dan entri yang masih menunggu", () => {
  IZIN = true;
  for (const v of ["tidak", "toko", "sales"]) {
    assert.equal(cekFieldBaru(SALES, "rusakTanggungan", v), true); // entri baru
    assert.equal(cekFieldDi(SALES, menunggu, "rusakTanggungan", v), true);
  }
  assert.equal(cekFieldBaru(SALES, "rusakTanggungan", "gratis"), false);
});

test("dengan izin: entri yang sudah disetujui tidak bisa diubah pilihannya oleh Sales", () => {
  IZIN = true;
  assert.equal(cekFieldDi(SALES, { ...dasar, status: "disetujui" }, "rusakTanggungan", "toko"), false);
  assert.equal(cekRecord(SALES, { ...dasar, rusakTanggungan: "toko" }, { ...dasar, rusakTanggungan: "sales" }), false);
});

test("dengan izin: Sales boleh mengubah pilihan selama entri menunggu, tetapi tidak boleh menyentuh rusakPiutangId", () => {
  IZIN = true;
  const lama = { ...menunggu, rusakTanggungan: "toko" };
  assert.equal(cekRecord(SALES, lama, { ...menunggu, rusakTanggungan: "sales" }), true);
  assert.equal(cekRecord(SALES, lama, { ...menunggu, rusakTanggungan: "tidak" }), true);
  assert.equal(cekField(SALES, "rusakPiutangId", undefined, "HPR-1"), false);
});

test("pilihan dibayar dari Sales hanya sah bila entri berstatus menunggu (tidak lewat jalur tanpa persetujuan)", () => {
  IZIN = true;
  assert.equal(cekBaru(SALES, { ...dasar, status: "disetujui", rusakTanggungan: "toko" }), false);
  assert.equal(cekBaru(SALES, { ...menunggu, rusakTanggungan: "toko" }), true);
  assert.equal(cekBaru(SALES, { ...dasar, status: "disetujui", rusakTanggungan: "tidak" }), true);
  assert.equal(cekBaru(SALES, { ...dasar, status: "disetujui" }), true);
  assert.equal(cekBaru(ADMIN, { ...dasar, status: "disetujui", rusakTanggungan: "toko" }), true);
  IZIN = false;
});

test("izin bolehTentukanRusak: hanya Admin/Manajer yang bisa menyalakan di data pengguna", () => {
  const pg = rules.rules.gwg_data.shared.pengguna["$penggunaId"].bolehTentukanRusak[".validate"];
  const treeP = { gwg_data: { shared: { pengguna: {
    ["U_" + enc(SALES)]: { role: "Sales", email: SALES }, ["U_" + enc(ADMIN)]: { role: "Admin", email: ADMIN } } } } };
  const pathP = ["gwg_data", "shared", "pengguna", "U_" + enc(SALES), "bolehTentukanRusak"];
  const cekP = (email, nilai) => {
    const baru = JSON.parse(JSON.stringify(treeP)); baru.gwg_data.shared.pengguna["U_" + enc(SALES)].bolehTentukanRusak = nilai;
    return !!run(pg, { auth: auth(email), root: snap(treeP), data: snap(treeP, pathP), newData: snap(baru, pathP), now: NOW });
  };
  assert.equal(cekP(ADMIN, true), true);
  assert.equal(cekP(SALES, true), false);
  assert.equal(cekP(SALES, false), true);
});
