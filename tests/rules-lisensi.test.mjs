// Lisensi langganan ditegakkan di Rules: gwg_data/_license/batas dibandingkan dengan `now` server.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

String.prototype.matches = function (r) { return r.test(String(this)); };
String.prototype.beginsWith = function (s) { return String(this).startsWith(s); };
const realReplace = String.prototype.replace;

const raw = readFileSync(new URL("../firebase-rules/database_rules_v32_lisensi.json", import.meta.url), "utf8");
const rules = JSON.parse(raw.split("__SUPER_ADMIN_EMAIL__").join("vendor@contoh.com")).rules.gwg_data;
const SUPER = "vendor@contoh.com";

function snap(tree, path = []) {
  const get = () => path.reduce((n, k) => (n == null ? undefined : n[k]), tree);
  return {
    child: (p) => snap(tree, [...path, ...String(p).split("/")]),
    val: () => get() ?? null,
    exists: () => get() != null,
    hasChildren: () => !!get() && typeof get() === "object" && Object.keys(get()).length > 0,
    hasChild: (p) => snap(tree, [...path, ...String(p).split("/")]).exists(),
    isNumber: () => typeof get() === "number",
    isString: () => typeof get() === "string",
  };
}
function run(expr, email, tree, extra = {}) {
  String.prototype.replace = function (a, b) { return typeof a === "string" ? this.split(a).join(b) : realReplace.call(this, a, b); };
  try {
    const vars = { auth: { token: { email, email_verified: true } }, root: snap(tree), now: NOW, ...extra };
    return new Function(...Object.keys(vars), `return (${expr});`)(...Object.values(vars));
  } finally { String.prototype.replace = realReplace; }
}

const NOW = 1_800_000_000_000;
const ID = (e) => "U_" + e.replace(/\./g, "_dot_").replace(/@/g, "_at_");
const pengguna = {
  [ID("admin@klien.com")]: { role: "Admin" },
  [ID("vendor@contoh.com")]: { role: "Admin" },
  [ID("manajer@klien.com")]: { role: "Manajer" },
  [ID("sales@klien.com")]: { role: "Sales" },
};
const pohon = (lisensi) => ({ gwg_data: { shared: { pengguna }, _config: { superAdminEmail: SUPER }, ...(lisensi ? { _license: lisensi } : {}) } });
const AKTIF = pohon({ batas: NOW + 1000 });
const KEDALUWARSA = pohon({ batas: NOW - 1000 });
const NONAKTIF = pohon({ status: "nonaktif", batas: 1 });
const BELUM_ADA = pohon(null);

// Setiap .write di bawah shared (selain presence) harus berakhiran syarat lisensi.
function* semuaWrite(node, path = "") {
  for (const [k, v] of Object.entries(node)) {
    if (k === ".write" && typeof v === "string") yield [path, v];
    else if (v && typeof v === "object") yield* semuaWrite(v, `${path}/${k}`);
  }
}
test("semua .write data bisnis memuat syarat lisensi (kecuali presence)", () => {
  let n = 0;
  for (const [path, expr] of semuaWrite(rules.shared, "shared")) {
    if (path.startsWith("shared/presence")) { assert.ok(!expr.includes("_license"), path); continue; }
    n++;
    assert.ok(expr.includes("gwg_data/_license/batas"), `${path} belum memuat syarat lisensi`);
    assert.ok(expr.trimEnd().endsWith(")"), path);
  }
  assert.ok(n >= 30, `hanya ${n} aturan tulis ditemukan`);
});

const sasaran = {
  wilayah: [rules.shared.wilayah, {}],
  rute: [rules.shared.rute, {}],
  produk: [rules.shared.produk, {}],
  stokAwal: [rules.shared.stokAwal, {}],
  "kasTransaksi/$id": [rules.shared.kasTransaksi.$id, { $id: "k1", data: snap({}), newData: snap({}) }],
  "kontrol/$tahun/$id": [rules.shared.kontrol.$tahun.$id, { $tahun: "2026", $id: "c1", data: snap({}), newData: snap({}) }],
};

for (const [nama, [node, extra]] of Object.entries(sasaran)) {
  test(`${nama}: Admin boleh tulis saat lisensi aktif / belum diatur`, () => {
    assert.equal(run(node[".write"], "admin@klien.com", AKTIF, extra), true);
    assert.equal(run(node[".write"], "admin@klien.com", BELUM_ADA, extra), true);
  });
  test(`${nama}: Admin ditolak saat kedaluwarsa atau dinonaktifkan`, () => {
    assert.equal(run(node[".write"], "admin@klien.com", KEDALUWARSA, extra), false);
    assert.equal(run(node[".write"], "admin@klien.com", NONAKTIF, extra), false);
  });
  test(`${nama}: Super Admin tidak pernah diblokir`, () => {
    assert.equal(run(node[".write"], SUPER, KEDALUWARSA, extra), true);
    assert.equal(run(node[".write"], SUPER, NONAKTIF, extra), true);
  });
}

test("v32 hanya memuat 2 placeholder email (sama dengan v31) dan bypass Super Admin memakai _config/superAdminEmail", () => {
  assert.equal((raw.match(/__SUPER_ADMIN_EMAIL__/g) || []).length, 2);
  const tanpaGanti = JSON.parse(raw).rules.gwg_data; // placeholder tidak diganti sama sekali
  assert.equal(run(tanpaGanti.shared.wilayah[".write"], SUPER, KEDALUWARSA), true);
  assert.equal(run(tanpaGanti.shared.wilayah[".write"], "admin@klien.com", KEDALUWARSA), false);
  assert.equal(run(tanpaGanti._license[".write"], SUPER, KEDALUWARSA), true);
  assert.equal(run(tanpaGanti._license[".write"], "admin@klien.com", KEDALUWARSA), false);
});

test("tabel pengguna: Admin klien tidak bisa mengangkat akun lain saat lisensi mati", () => {
  const node = rules.shared.pengguna.$penggunaId;
  const extra = { $penggunaId: ID("baru@klien.com"), data: snap({}), newData: snap({ role: "Admin", email: "baru@klien.com" }) };
  assert.equal(run(node[".write"], "admin@klien.com", AKTIF, extra), true);
  assert.equal(run(node[".write"], "admin@klien.com", KEDALUWARSA, extra), false);
});

test("_license: hanya Super Admin yang boleh menulis, semua login boleh membaca", () => {
  const w = rules._license[".write"], r = rules._license[".read"];
  assert.equal(run(w, SUPER, AKTIF), true);
  assert.equal(run(w, "admin@klien.com", AKTIF), false);
  assert.equal(run(w, "admin@klien.com", KEDALUWARSA), false);
  assert.equal(run(w, "sales@klien.com", AKTIF), false);
  assert.equal(run(r, "sales@klien.com", KEDALUWARSA), true);
});

test("_license: validasi bentuk data", () => {
  const v = (n, val) => run(rules._license[n][".validate"], SUPER, AKTIF, { newData: { isNumber: () => typeof val === "number", isString: () => typeof val === "string", val: () => val } });
  assert.equal(v("batas", 5), true);
  assert.equal(v("batas", "5"), false);
  assert.equal(v("status", "aktif"), true);
  assert.equal(v("status", "gratis"), false);
  assert.equal(v("tenggangHari", 91), false);
  assert.equal(v("pesan", "x".repeat(301)), false);
});

test("Sales menambah toko baru: diizinkan saat aktif, ditolak saat lisensi mati", () => {
  const sales = { role: "Sales", bolehTambahToko: true, wilayahId: "w1" };
  const mk = (lisensi) => ({ gwg_data: { shared: { pengguna: { [ID("sales@klien.com")]: sales }, rute: { r1: { wilayahId: "w1" } } }, ...(lisensi ? { _license: lisensi } : {}) } });
  const extra = { $tokoId: "t1", data: snap(null), newData: snap({ dibuatOleh: "sales@klien.com", nama: "Toko A", ruteId: "r1", status: "Baru" }) };
  const w = rules.shared.toko.$tokoId[".write"];
  assert.equal(run(w, "sales@klien.com", mk({ batas: NOW + 1000 }), extra), true);
  assert.equal(run(w, "sales@klien.com", mk(null), extra), true);
  assert.equal(run(w, "sales@klien.com", mk({ batas: NOW - 1 }), extra), false);
});

test("pengaturan analitikToko (di _config) ikut baca-saja saat lisensi mati", () => {
  const w = rules._config.analitikToko[".write"];
  assert.ok(w.includes("gwg_data/_license/batas"));
  assert.equal(w, rules.shared.bagiHasilConfig[".write"]); // paritas dengan aturan bagi hasil
});
