// Kunci field Kontrol yang sudah disetujui + kunci Tutup Buku tabel keuangan & jurnal.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const S = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v39_kunci_field_tutupbuku.json", import.meta.url), "utf8")).rules.gwg_data.shared;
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
const clone = (o) => JSON.parse(JSON.stringify(o));

const authOf = (email) => ({ token: { email, email_verified: true } });
const E = "s@x.com", M = "m@x.com";
const tree = (extra) => ({ gwg_data: { shared: {
  pengguna: { ["U_" + enc(E)]: { role: "Sales", wilayahId: "W1", langsungDisetujui: true }, ["U_" + enc(M)]: { role: "Manajer" } },
  rute: { R1: { wilayahId: "W1" } }, toko: { T1: { ruteId: "R1" } }, tutupBuku: { "2026-08": { id: "2026-08" } }, ...extra } } });
const ev = (expr, email, before, after, path, vars = {}) => run(expr, { auth: authOf(email), root: snap(before), data: snap(before, path), newData: snap(after, path), now: 1800000000000, ...vars });

function ubahField(field, nilai, rec = {}) {
  const lama = { id: "K1", tokoId: "T1", status: "disetujui", tanggal: "2026-09-01", createdBy: "lain@x.com", nominalDisetor: 100, ...rec };
  const wrap = (r) => tree({ kontrol: { 2026: { K1: r } } });
  return ev(S.kontrol.$tahun.$id.$field[".validate"], E, wrap(lama), wrap({ ...lama, [field]: nilai }), ["gwg_data", "shared", "kontrol", "2026", "K1", field], { $field: field, $id: "K1", $tahun: "2026" });
}
test("Sales tidak bisa mengubah field uang pada kontrol orang lain yang sudah disetujui", () => {
  for (const [f, v] of [["nominalDisetor", 0], ["tagihanLama", 0], ["piutangId", "x"], ["salesPelapor", "y"], ["ditarik_P1", true]])
    assert.equal(ubahField(f, v), false, f);
});
test("Sales: koreksi entri sendiri & entri menunggu tetap boleh", () => {
  assert.equal(ubahField("nominalDisetor", 0, { status: "menunggu" }), true);
  assert.equal(ubahField("nominalDisetor", 0, { createdBy: E, bulanKoreksi: "2026-09" }), true);
  assert.equal(ubahField("bulanKoreksi", "2026-09", { createdBy: E }), true);
});

function tulis(tabel, lama, baru, path = [tabel, "X"], node = S[tabel].$id) {
  const wrap = (r) => tree(r === undefined ? {} : path.reduceRight((a, k) => ({ [k]: a }), r));
  return ev(node[".write"], M, wrap(lama), wrap(baru), ["gwg_data", "shared", ...path], { $id: "X", $tahun: "2026" });
}
const kas = (tanggal, extra = {}) => ({ tanggal, bulanKey: tanggal.slice(0, 7), ...extra });
test("kas: bulan terkunci tidak bisa ditimpa atau dipindah, bulanKey wajib", () => {
  assert.equal(tulis("kasTransaksi", kas("2026-08-05"), { tanggal: "2026-08-05" }), false);
  assert.equal(tulis("kasTransaksi", kas("2026-08-05"), kas("2026-09-05")), false);
  assert.equal(tulis("kasTransaksi", kas("2026-09-05"), { tanggal: "2026-09-05" }), false);
  assert.equal(tulis("kasTransaksi", undefined, { tanggal: "2026-09-05" }), false);
  assert.equal(tulis("kasTransaksi", undefined, kas("2026-09-05")), true);
  assert.equal(tulis("kasTransaksi", kas("2026-09-05"), undefined), true);
});
test("hutang: pelunasan di bulan terkunci tetap boleh", () => {
  assert.equal(tulis("hutangPiutang", kas("2026-08-05"), kas("2026-08-05", { terbayar: 5 })), true);
});
test("jurnal: bulan terkunci ditolak, kecuali jurnal penutup", () => {
  const j = (lama, baru) => tulis("jurnalUmum", lama, baru, ["jurnalUmum", "2026", "X"], S.jurnalUmum.$tahun.$id);
  assert.equal(j(undefined, kas("2026-08-05", { sumberTipe: "kas" })), false);
  assert.equal(j(kas("2026-08-05", { sumberTipe: "kas" }), undefined), false);
  assert.equal(j(undefined, kas("2026-08-31", { sumberTipe: "tutupBuku-amortisasi" })), true);
  assert.equal(j(undefined, kas("2026-09-05", { sumberTipe: "kas" })), true);
});
