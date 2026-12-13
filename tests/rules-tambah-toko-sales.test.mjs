// Rules v23: Sales boleh MEMBUAT toko baru (toko/{id}) hanya bila pengguna.bolehTambahToko === true (diberi Admin),
// rute tujuan ada DAN berada di wilayah tugas Sales itu, status awal Aktif/Baru, dan dibuatOleh = email sendiri.
// Toko yang sudah ada tidak bisa ditimpa lewat jalur ini. Flag true hanya bisa disetel Admin.
// Jalankan: node --import ./tests/register.mjs --test tests/rules-tambah-toko-sales.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v23_tambah_toko_sales.json", import.meta.url), "utf8"));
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

const SALES = "sales.a@x.com", TANPA_WILAYAH = "sales.c@x.com", VIEWER = "viewer@x.com", ADMIN = "admin@x.com";
const authDari = (email) => ({ token: { email, email_verified: true } });
const dasar = (izin) => ({
  pengguna: {
    ["U_" + enc(SALES)]: { role: "Sales", wilayahId: "W1", email: SALES, ...(izin === undefined ? {} : { bolehTambahToko: izin }) },
    ["U_" + enc(TANPA_WILAYAH)]: { role: "Sales", email: TANPA_WILAYAH, bolehTambahToko: true },
    ["U_" + enc(VIEWER)]: { role: "Viewer", wilayahId: "W1", email: VIEWER, bolehTambahToko: true },
    ["U_" + enc(ADMIN)]: { role: "Admin", email: ADMIN },
  },
  rute: { R1: { wilayahId: "W1" }, R2: { wilayahId: "W2" }, R3: { wilayahId: "W1" } },
  toko: { TLAMA: { nama: "Toko Lama", ruteId: "R1", status: "Aktif", dibuatOleh: SALES } },
});
const wrap = (shared) => ({ gwg_data: { shared } });
const nodeBaru = (o = {}) => ({ id: "TBARU", nama: "Toko Baru", ruteId: "R1", status: "Aktif", kode: "GW-RTE-001", dibuatOleh: SALES, ...o });
const PATH = (id) => ["gwg_data", "shared", "toko", id];

// Tulis toko/{id} sebagai node utuh. `id` default TBARU (belum ada); pakai TLAMA untuk uji timpa.
function buat(email, izin, node = nodeBaru(), id = "TBARU") {
  const before = wrap(dasar(izin));
  const sesudah = dasar(izin); sesudah.toko = { ...sesudah.toko, [id]: node };
  const after = wrap(sesudah);
  return run(sh.toko["$tokoId"][".write"], { auth: authDari(email), root: snap(before), data: snap(before, PATH(id)), newData: snap(after, PATH(id)), $tokoId: id, now: 1 });
}

test("Sales berizin boleh membuat toko di rute wilayahnya (Aktif / Baru)", () => {
  assert.equal(buat(SALES, true), true);
  assert.equal(buat(SALES, true, nodeBaru({ status: "Baru" })), true);
  assert.equal(buat(SALES, true, nodeBaru({ ruteId: "R3" })), true);
});
test("Sales berizin boleh membuat toko beserta produk & stok awal (field validasi tetap berlaku)", () => {
  assert.equal(buat(SALES, true, nodeBaru({ produkIds: ["P1"], produk_P1: true, stok_P1: 12 })), true);
});
test("Sales berizin DITOLAK membuat toko di rute wilayah lain / rute tidak ada / tanpa ruteId", () => {
  assert.equal(buat(SALES, true, nodeBaru({ ruteId: "R2" })), false);
  assert.equal(buat(SALES, true, nodeBaru({ ruteId: "RX" })), false);
  const tanpaRute = nodeBaru(); delete tanpaRute.ruteId;
  assert.equal(buat(SALES, true, tanpaRute), false);
});
test("Sales TANPA izin (false / belum ada) ditolak membuat toko", () => {
  assert.equal(buat(SALES, false), false);
  assert.equal(buat(SALES, undefined), false);
});
test("Status awal Non-Aktif / sembarang ditolak untuk Sales", () => {
  assert.equal(buat(SALES, true, nodeBaru({ status: "Non-Aktif" })), false);
  assert.equal(buat(SALES, true, nodeBaru({ status: "Hapus" })), false);
});
test("dibuatOleh wajib email Sales sendiri (tidak bisa mengaku orang lain / kosong)", () => {
  assert.equal(buat(SALES, true, nodeBaru({ dibuatOleh: "orang.lain@x.com" })), false);
  const tanpa = nodeBaru(); delete tanpa.dibuatOleh;
  assert.equal(buat(SALES, true, tanpa), false);
});
test("Toko yang SUDAH ada tidak bisa ditimpa Sales lewat jalur tambah", () => {
  assert.equal(buat(SALES, true, nodeBaru({ id: "TLAMA", nama: "Dirombak" }), "TLAMA"), false);
});
test("Sales tanpa wilayah tugas / role non-Sales (Viewer) ditolak walau flag true", () => {
  assert.equal(buat(TANPA_WILAYAH, true), false);
  assert.equal(buat(VIEWER, true), false);
});
test("Nama wajib string (objek / angka ditolak)", () => {
  assert.equal(buat(SALES, true, nodeBaru({ nama: 5 })), false);
});

// Validasi field tetap jalan untuk node baru (nama maks 200, stok angka >= 0, status regex)
const nodeField = sh.toko["$tokoId"]["$field"];
const validField = (field, nilai) => {
  const t = wrap({ ...dasar(true), toko: { TBARU: { [field]: nilai } } });
  return run(nodeField[".validate"], { auth: authDari(SALES), root: snap(t), data: snap(wrap(dasar(true)), [...PATH("TBARU"), field]), newData: snap(t, [...PATH("TBARU"), field]), $tokoId: "TBARU", $field: field });
};
test("Validasi field toko baru: nama, status, stok", () => {
  assert.equal(validField("nama", "x".repeat(200)), true);
  assert.equal(validField("nama", "x".repeat(201)), false);
  assert.equal(validField("nama", ""), false);
  assert.equal(validField("status", "Baru"), true);
  assert.equal(validField("status", "Lainnya"), false);
  assert.equal(validField("stok_P1", 5), true);
  assert.equal(validField("stok_P1", "5"), false);
  assert.equal(validField("stok_P1", -1), false);
});

// Jalur lama tetap utuh: Sales berizin tambah TIDAK otomatis boleh mengubah nama toko yang sudah ada
test("Izin tambah toko tidak membuka ubah nama/rute toko yang sudah ada", () => {
  const before = wrap(dasar(true)), sesudah = dasar(true);
  sesudah.toko = { TLAMA: { ...sesudah.toko.TLAMA, nama: "Ganti Nama" } };
  const after = wrap(sesudah);
  const ok = run(nodeField[".write"], { auth: authDari(SALES), root: snap(before), data: snap(before, [...PATH("TLAMA"), "nama"]), newData: snap(after, [...PATH("TLAMA"), "nama"]), $tokoId: "TLAMA", $field: "nama", now: 1 });
  assert.equal(ok, false);
});

// Admin tetap menulis lewat aturan di level `toko` (bukan lewat $tokoId)
test("Admin tetap boleh menulis toko (aturan level toko tidak berubah)", () => {
  const before = wrap(dasar(undefined));
  const ok = run(sh.toko[".write"], { auth: authDari(ADMIN), root: snap(before) });
  assert.equal(ok, true);
});

// Flag: hanya Admin yang bisa menyetel true
const nodeFlag = sh.pengguna["$penggunaId"]["bolehTambahToko"];
const validFlag = (email, nilai) => { const t = wrap(dasar(nilai)); return run(nodeFlag[".validate"], { auth: authDari(email), root: snap(t), newData: snap(t, ["gwg_data", "shared", "pengguna", "U_" + enc(SALES), "bolehTambahToko"]) }); };
test("Hanya Admin yang bisa menyetel bolehTambahToko = true", () => {
  assert.equal(validFlag(ADMIN, true), true);
  assert.equal(validFlag(SALES, true), false);
  assert.equal(validFlag(SALES, false), true);
});
