// HPP RAHASIA — Harga Modal/HPP tidak boleh sampai ke Sales.
// Jalankan: node --import ./tests/register.mjs --test tests/hpp-rahasia.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  polosProduk, pisahRecordProduk, bersihkanProdukHpp, gabungkanHppKeProduk, bangunMigrasiHpp, pisahHppSnapshot,
} from "../src/lib/hppRahasia.js";

// ── Rules ───────────────────────────────────────────────────────────────
const f25 = new URL("../firebase-rules/database_rules_v25_hpp_rahasia.json", import.meta.url);
const fTpl = new URL("../firebase-rules/database.rules.template.json", import.meta.url);
const rules = JSON.parse(readFileSync(existsSync(f25) ? f25 : fTpl, "utf8"));
const sh = rules.rules.gwg_data.shared;
String.prototype.matches = function (r) { return r.test(String(this)); };
String.prototype.beginsWith = function (s) { return String(this).startsWith(s); };
const enc = (e) => e.toLowerCase().replace(/\./g, "_dot_").replace(/@/g, "_at_");
function snap(tree, path = []) {
  const get = () => path.reduce((n, k) => (n == null ? undefined : n[k]), tree);
  return {
    child: (p) => snap(tree, [...path, ...p.split("/")]),
    val: () => { const v = get(); return v === undefined ? null : v; },
    exists: () => get() !== undefined && get() !== null,
    isNumber: () => typeof get() === "number", isString: () => typeof get() === "string",
    parent: () => snap(tree, path.slice(0, -1)),
  };
}
const run = (expr, vars) => { const n = Object.keys(vars); return new Function(...n, `return (${expr});`)(...n.map((k) => vars[k])); };
const U = { admin: "admin@x.com", manajer: "mgr@x.com", sales: "sales@x.com", viewer: "viewer@x.com" };
const dasar = () => ({ gwg_data: { shared: { pengguna: {
  ["U_" + enc(U.admin)]: { role: "Admin" }, ["U_" + enc(U.manajer)]: { role: "Manajer" },
  ["U_" + enc(U.sales)]: { role: "Sales" }, ["U_" + enc(U.viewer)]: { role: "Viewer" },
} } } });
const auth = (email) => ({ token: { email, email_verified: true } });
const bisa = (aturan, email) => run(aturan, { auth: auth(email), root: snap(dasar()), now: 1, data: snap(dasar()), newData: snap(dasar()) });

test("rules: produkHpp hanya bisa dibaca & ditulis Admin/Manajer — Sales & Viewer ditolak", () => {
  const n = sh.produkHpp;
  assert.ok(n, "path produkHpp harus ada di rules");
  for (const ok of [U.admin, U.manajer]) { assert.equal(bisa(n[".read"], ok), true); assert.equal(bisa(n[".write"], ok), true); }
  for (const no of [U.sales, U.viewer]) { assert.equal(bisa(n[".read"], no), false); assert.equal(bisa(n[".write"], no), false); }
});
test("rules: produk masih bisa dibaca Sales, tapi field hargaModal dilarang tertulis di dalamnya", () => {
  assert.equal(bisa(sh.produk[".read"], U.sales), true);
  assert.equal(bisa(sh.produk[".write"], U.sales), false);
  assert.equal(sh.produk["$id"].hargaModal[".validate"], false);
});
test("rules: tidak ada rule yang membuka produkHpp lewat path induk untuk Sales", () => {
  // produkHpp tidak boleh ikut terbaca lewat `shared` / `gwg_data` (izin baca turun ke anak).
  assert.equal(rules.rules[".read"], undefined);
  assert.equal(rules.rules.gwg_data[".read"], undefined);
  assert.equal(sh[".read"], undefined);
});

// ── Pemisahan data ─────────────────────────────────────────────────────
test("pisahRecordProduk: hargaModal dipisah, kosong → tidak ditulis", () => {
  assert.deepEqual(pisahRecordProduk({ id: "P1", nama: "A", hargaModal: "30000" }), { record: { id: "P1", nama: "A" }, hpp: 30000 });
  assert.equal(pisahRecordProduk({ id: "P1", hargaModal: "" }).hpp, undefined);
  assert.equal(pisahRecordProduk({ id: "P1", hargaModal: 0 }).hpp, 0);
  assert.equal("hargaModal" in polosProduk({ id: "P1", hargaModal: 5 }), false);
});
test("bersihkanProdukHpp: save() dengan objek db hasil gabungan tidak menulis produk lagi, hanya HPP yang berubah", () => {
  const prev = { produk: [{ id: "P1", nama: "A", harga: 100 }, { id: "P2", nama: "B", harga: 200 }], produkHpp: { P1: 30, P2: 50 } };
  const gabung = gabungkanHppKeProduk(prev.produk, prev.produkHpp);
  const sama = bersihkanProdukHpp(prev, { ...prev, produk: gabung });
  assert.deepEqual(sama.hppUpd, {});
  assert.equal(sama.dbBersih.produk[0], prev.produk[0]); // referensi lama → diff save() tidak menulis ulang
  assert.equal(sama.dbBersih.produk[1], prev.produk[1]);
  const ubah = bersihkanProdukHpp(prev, { ...prev, produk: gabung.map(p => (p.id === "P2" ? { ...p, hargaModal: 55 } : p)) });
  assert.deepEqual(ubah.hppUpd, { "produkHpp/P2": 55 });
  assert.equal(ubah.dbBersih.produk.some(p => "hargaModal" in p), false);
  assert.equal(ubah.dbBersih.produkHpp.P2, 55);
});
test("bersihkanProdukHpp: produk baru/dihapus lewat save() ikut memperbarui produkHpp", () => {
  const prev = { produk: [{ id: "P1", harga: 1 }], produkHpp: { P1: 10 } };
  const baru = bersihkanProdukHpp(prev, { ...prev, produk: [{ id: "P1", harga: 1 }, { id: "P3", harga: 9, hargaModal: 4 }] });
  assert.deepEqual(baru.hppUpd, { "produkHpp/P3": 4 });
  const hapus = bersihkanProdukHpp(prev, { ...prev, produk: [] });
  assert.deepEqual(hapus.hppUpd, { "produkHpp/P1": null });
});
test("bersihkanProdukHpp: perangkat Sales (tanpa produkHpp) tidak pernah menghasilkan penulisan HPP", () => {
  const prev = { produk: [{ id: "P1", harga: 1 }], produkHpp: {} };
  const r = bersihkanProdukHpp(prev, { ...prev, produk: [{ id: "P1", harga: 2 }] });
  assert.deepEqual(r.hppUpd, {});
});
test("gabungkanHppKeProduk: tanpa produkHpp (Sales) mengembalikan array yang sama persis", () => {
  const produk = [{ id: "P1", harga: 1 }];
  assert.equal(gabungkanHppKeProduk(produk, {}), produk);
  assert.equal(gabungkanHppKeProduk(produk, undefined), produk);
  assert.equal(gabungkanHppKeProduk(produk, { P1: 7 })[0].hargaModal, 7);
});
test("bangunMigrasiHpp: pindahkan hargaModal lama ke produkHpp, tidak menimpa yang sudah ada, idempoten", () => {
  const server = { P1: { id: "P1", hargaModal: 30 }, P2: { id: "P2", hargaModal: 0 }, P3: { id: "P3" }, P4: { id: "P4", hargaModal: 9 } };
  const upd = bangunMigrasiHpp(server, { P4: 99 });
  assert.deepEqual(upd, {
    "produkHpp/P1": 30, "produk/P1/hargaModal": null,
    "produkHpp/P2": 0, "produk/P2/hargaModal": null,
    "produk/P4/hargaModal": null,
  });
  assert.deepEqual(bangunMigrasiHpp({ P1: { id: "P1" } }, { P1: 30 }), {}); // sudah bersih → tidak ada yang dilakukan
});
test("pisahHppSnapshot: backup format lama (hargaModal di produk) maupun baru (produkHpp) dipulihkan tanpa hargaModal di produk", () => {
  const lama = pisahHppSnapshot({ produk: [{ id: "P1", hargaModal: 30 }, { id: "P2" }] });
  assert.deepEqual(lama, { produkBersih: [{ id: "P1" }, { id: "P2" }], hpp: { P1: 30 } });
  const baru = pisahHppSnapshot({ produk: [{ id: "P1" }], produkHpp: { P1: 31 } });
  assert.deepEqual(baru.hpp, { P1: 31 });
  // nilai produkHpp di snapshot menang atas sisa hargaModal di record
  assert.deepEqual(pisahHppSnapshot({ produk: [{ id: "P1", hargaModal: 1 }], produkHpp: { P1: 2 } }).hpp, { P1: 2 });
});
