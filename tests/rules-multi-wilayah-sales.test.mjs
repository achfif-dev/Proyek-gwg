// Rules v24: Sales boleh memegang beberapa wilayah (pengguna.wilayahIds, plus wilayahId sebagai wilayah utama).
// Jalankan: node --import ./tests/register.mjs --test tests/rules-multi-wilayah-sales.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fieldWilayah, wilayahPengguna } from "../src/lib/wilayahAkses.js";
import { hitungPeringatanToko } from "../src/lib/analitikToko.js";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v24_multi_wilayah_sales.json", import.meta.url), "utf8"));
const sh = rules.rules.gwg_data.shared;
String.prototype.matches = function (r) { return r.test(String(this)); };
String.prototype.beginsWith = function (s) { return String(this).startsWith(s); };

const enc = (e) => e.toLowerCase().replace(/\./g, "_dot_").replace(/@/g, "_at_");
function snap(tree, path = []) {
  const get = () => path.reduce((n, k) => (n == null ? undefined : n[k]), tree);
  return {
    child: (p) => { assert.ok(typeof p === "string" && p !== "", "child() harus string tidak kosong"); return snap(tree, [...path, ...p.split("/")]); },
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
const authDari = (email) => ({ token: { email, email_verified: true } });
const dasar = () => ({ gwg_data: { shared: {
  pengguna: {
    ["U_" + enc(SALES)]: { role: "Sales", email: SALES, bolehTambahToko: true, bolehPindahRuteToko: true, ...fieldWilayah(["W1", "W2"]) },
    ["U_" + enc(ADMIN)]: { role: "Admin", email: ADMIN },
  },
  rute: { R1: { wilayahId: "W1" }, R2: { wilayahId: "W2" }, R3: { wilayahId: "W3" } },
  toko: { T1: { ruteId: "R1" }, T2: { ruteId: "R2" }, T3: { ruteId: "R3" } },
} } });
const P = ["gwg_data", "shared"];

const tambahToko = (ruteId) => {
  const before = dasar(), after = dasar();
  after.gwg_data.shared.toko.BARU = { nama: "Baru", ruteId, status: "Aktif", dibuatOleh: SALES };
  return run(sh.toko["$tokoId"][".write"], { auth: authDari(SALES), root: snap(before), data: snap(before, [...P, "toko", "BARU"]), newData: snap(after, [...P, "toko", "BARU"]), $tokoId: "BARU", now: 1 });
};
const ubahToko = (tokoId, field, nilai) => {
  const before = dasar(), after = dasar();
  after.gwg_data.shared.toko[tokoId][field] = nilai;
  const path = [...P, "toko", tokoId, field];
  return run(sh.toko["$tokoId"]["$field"][".write"], { auth: authDari(SALES), root: snap(before), data: snap(before, path), newData: snap(after, path), $tokoId: tokoId, $field: field, now: 1 });
};
const luarRute = (wilayahId) => {
  const before = dasar(), after = dasar();
  after.gwg_data.shared.penjualanLuar = { L1: { wilayahId } };
  const path = [...P, "penjualanLuar", "L1"];
  return run(sh.penjualanLuar["$id"][".write"], { auth: authDari(SALES), root: snap(before), data: snap(before, path), newData: snap(after, path), $id: "L1", now: 1 });
};

test("Sales dua wilayah boleh menambah toko di keduanya, ditolak di wilayah lain", () => {
  assert.equal(tambahToko("R1"), true);
  assert.equal(tambahToko("R2"), true);
  assert.equal(tambahToko("R3"), false);
});
test("Ubah status toko & pindah rute mengikuti semua wilayah tugas", () => {
  assert.equal(ubahToko("T2", "status", "Baru"), true);
  assert.equal(ubahToko("T3", "status", "Baru"), false);
  assert.equal(ubahToko("T1", "ruteId", "R2"), true);
  assert.equal(ubahToko("T1", "ruteId", "R3"), false);
});
test("Penjualan luar rute hanya untuk wilayah tugas", () => {
  assert.equal(luarRute("W2"), true);
  assert.equal(luarRute("W3"), false);
});
test("wilayahIds hanya bisa disetel Admin", () => {
  const expr = sh.pengguna["$penggunaId"].wilayahIds["$wilayahKey"][".validate"];
  const t = dasar(), path = [...P, "pengguna", "U_" + enc(SALES), "wilayahIds", "W2"];
  const cek = (email) => run(expr, { auth: authDari(email), root: snap(t), newData: snap(t, path) });
  assert.equal(cek(ADMIN), true);
  assert.equal(cek(SALES), false);
});

test("wilayahPengguna: data lama, data baru, dan kosong", () => {
  assert.deepEqual(wilayahPengguna({ wilayahId: "W1" }), ["W1"]);
  assert.deepEqual(wilayahPengguna(fieldWilayah(["W1", "W2"])), ["W1", "W2"]);
  assert.deepEqual(wilayahPengguna(fieldWilayah([])), []);
  assert.equal(fieldWilayah(["W1"]).wilayahIds, null);
});
test("Perlu Perhatian: wilayahIds membatasi, [] tidak menampilkan apa pun", () => {
  const d = dasar().gwg_data.shared;
  const toko = Object.entries(d.toko).map(([id, t]) => ({ id, status: "Aktif", ...t }));
  const rute = Object.entries(d.rute).map(([id, r]) => ({ id, ...r }));
  const hitung = (wilayahIds) => hitungPeringatanToko({ toko, rute, kontrol: [], produk: [], hariIni: "2026-12-13", wilayahIds }).tanpaRiwayat;
  assert.equal(hitung(null), 3);
  assert.equal(hitung(["W1", "W2"]), 2);
  assert.equal(hitung([]), 0);
});
