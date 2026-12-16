// Saklar persetujuan per Sales (pengguna.langsungDisetujui).
// Jalankan: node --import ./tests/register.mjs --test tests/rules-persetujuan-per-sales.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v26_persetujuan_per_sales.json", import.meta.url), "utf8"));
const sh = rules.rules.gwg_data.shared;
String.prototype.matches = function (r) { return r.test(String(this)); };
String.prototype.beginsWith = function (s) { return String(this).startsWith(s); };

const enc = (e) => e.toLowerCase().replace(/\./g, "_dot_").replace(/@/g, "_at_");
function snap(tree, path = []) {
  const get = () => path.reduce((n, k) => (n == null ? undefined : n[k]), tree);
  return {
    child: (p) => snap(tree, [...path, ...String(p).split("/")]),
    val: () => get() ?? null,
    exists: () => get() != null,
    isNumber: () => typeof get() === "number",
    isString: () => typeof get() === "string",
    isBoolean: () => typeof get() === "boolean",
    hasChild: (k) => get()?.[k] != null,
    hasChildren: () => !!get() && typeof get() === "object",
    parent: () => snap(tree, path.slice(0, -1)),
  };
}
const run = (expr, vars) => new Function(...Object.keys(vars), `return (${expr});`)(...Object.values(vars));
const clone = (o) => JSON.parse(JSON.stringify(o));

const NOW = 1_800_000_000_000, SALES = "sales.a@x.com", ME = "U_" + enc(SALES);
const OLEH = "Otomatis (tanpa persetujuan)";
const auth = { token: { email: SALES, email_verified: true } };
const base = (langsung) => ({ gwg_data: { shared: {
  pengguna: { [ME]: { role: "Sales", wilayahId: "W1", email: SALES, ...(langsung ? { langsungDisetujui: true } : {}) } },
  toko: { T1: { ruteId: "R1" }, T2: { ruteId: "R2" } }, rute: { R1: { wilayahId: "W1" }, R2: { wilayahId: "W2" } },
} } });
function put(tree, path, value) {
  const t = clone(tree); let n = t;
  path.slice(0, -1).forEach((k) => { n = n[k] ||= {}; });
  n[path.at(-1)] = value;
  return t;
}
const boleh = (rule, before, after, path, extra = {}) =>
  run(rule, { auth, now: NOW, root: snap(before), data: snap(before, path), newData: snap(after, path), ...extra });

const K = ["gwg_data", "shared", "kontrol", "2026", "K1"];
const kontrol = { id: "K1", tokoId: "T1", status: "disetujui", disetujuiOleh: OLEH, tindakLanjut: true, createdBy: SALES, createdAt: NOW, tanggal: "2026-12-01", stok_P1: 5 };
function buatKontrol(langsung, rec) {
  const b = base(langsung), a = put(b, K, rec), node = sh.kontrol.$tahun.$id;
  return boleh(node[".write"], b, a, K)
    && Object.keys(rec).every((f) => boleh(node.$field[".validate"], b, a, [...K, f], { $field: f }));
}

test("kontrol: langsung disetujui hanya untuk Sales yang persetujuannya dimatikan", () => {
  assert.equal(buatKontrol(true, kontrol), true);
  assert.equal(buatKontrol(false, kontrol), false);
  assert.equal(buatKontrol(true, { ...kontrol, tokoId: "T2" }), false, "luar wilayah");
  assert.equal(buatKontrol(true, { ...kontrol, createdBy: "lain@x.com" }), false, "atas nama orang lain");
});

test("kontrol: Sales tanpa persetujuan boleh menyelesaikan entri menunggu miliknya sendiri saja", () => {
  const rule = sh.kontrol.$tahun.$id.$field[".validate"];
  const ubah = (langsung, createdBy) => {
    const b = put(base(langsung), K, { ...kontrol, status: "menunggu", createdBy });
    const a = put(b, [...K, "status"], "disetujui");
    return boleh(rule, b, a, [...K, "status"], { $field: "status" });
  };
  assert.equal(ubah(true, SALES), true);
  assert.equal(ubah(false, SALES), false);
  assert.equal(ubah(true, "lain@x.com"), false);
});

for (const nama of ["penyesuaian", "penarikanToko"]) {
  test(`${nama}: status disetujui hanya untuk Sales yang persetujuannya dimatikan`, () => {
    const coba = (langsung, tokoId) => {
      const P = ["gwg_data", "shared", nama, "X1"];
      const b = base(langsung), a = put(b, P, { tokoId, status: "disetujui" });
      return boleh(sh[nama].$id[".write"], b, a, P);
    };
    assert.equal(coba(true, "T1"), true);
    assert.equal(coba(false, "T1"), false);
    assert.equal(coba(true, "T2"), false, "luar wilayah");
  });
}

test("toko: riwayat status (Tarik Toko langsung) hanya untuk Sales tanpa persetujuan", () => {
  const P = ["gwg_data", "shared", "toko", "T1", "statusHistory"];
  const coba = (langsung) => {
    const b = base(langsung);
    return boleh(sh.toko.$tokoId.$field[".write"], b, put(b, P, [1]), P, { $tokoId: "T1", $field: "statusHistory" });
  };
  assert.equal(coba(true), true);
  assert.equal(coba(false), false);
});

test("pengguna: Sales tidak bisa mematikan persetujuannya sendiri", () => {
  const P = ["gwg_data", "shared", "pengguna", ME, "langsungDisetujui"];
  const b = base(false);
  assert.equal(boleh(sh.pengguna.$penggunaId.langsungDisetujui[".validate"], b, put(b, P, true), P), false);
  assert.equal(boleh(sh.pengguna.$penggunaId[".write"], b, put(b, P, true), P.slice(0, -1), { $penggunaId: ME }), false);
});
