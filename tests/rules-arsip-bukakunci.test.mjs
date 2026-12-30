import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const D = "gwg_data"; 
const S = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v40_arsip_bukakunci.json", import.meta.url), "utf8")).rules[D].shared;
String.prototype.matches = function (r) { return r.test(String(this)); };
String.prototype.beginsWith = function (s) { return String(this).startsWith(s); };
const enc = (e) => "U_" + e.replace(/\./g, "_dot_").replace(/@/g, "_at_");
function snap(tree, p = []) {
  const get = () => p.reduce((n, k) => n?.[k], tree);
  return { child: (k) => snap(tree, [...p, ...String(k).split("/")]), val: () => get() ?? null, exists: () => get() != null, parent: () => snap(tree, p.slice(0, -1)), hasChild: (k) => get()?.[k] != null };
}
const users = { [enc("a@x.com")]: { role: "Admin" }, [enc("m@x.com")]: { role: "Manajer" }, [enc("s@x.com")]: { role: "Sales" } };
const db = (shared) => ({ [D]: { shared: { pengguna: users, ...shared } } });
function boleh(expr, email, sebelum, sesudah, path, vars = {}) {
  const all = { auth: { token: { email, email_verified: true } }, root: snap(db(sebelum)), data: snap(db(sebelum), [D, "shared", ...path]), newData: snap(db(sesudah), [D, "shared", ...path]), now: 1800000000000, ...vars };
  return new Function(...Object.keys(all), `return (${expr});`)(...Object.values(all));
}
const th = { $tahun: "2024" };
for (const [t, ix] of [["kontrol", "kontrolArchiveIndex"], ["jurnalUmum", "jurnalArchiveIndex"]]) {
  test(`${t}: hapus setahun hanya bersama pencatatan arsip baru`, () => {
    const isi = { [t]: { 2024: { K1: { id: "K1" } } } };
    const arsip = { [ix]: { 2024: { fileId: "f", archivedAt: "2026-01-01" } } };
    const w = S[t].$tahun[".write"];
    for (const e of ["a@x.com", "m@x.com"]) assert.equal(boleh(w, e, isi, arsip, [t, "2024"], th), true, e);
    assert.equal(boleh(w, "s@x.com", isi, arsip, [t, "2024"], th), false);
    assert.equal(boleh(w, "a@x.com", isi, {}, [t, "2024"], th), false, "tanpa arsip");
    assert.equal(boleh(w, "a@x.com", { ...isi, ...arsip }, arsip, [t, "2024"], th), false, "arsip lama");
    assert.equal(boleh(w, "a@x.com", isi, { ...isi, ...arsip }, [t, "2024"], th), false, "menimpa");
  });
}
test("Buka Kunci hanya Admin", () => {
  const kunci = { tutupBuku: { "2026-08": { id: "2026-08" } } };
  const tabel = S.tutupBuku[".write"], satu = S.tutupBuku.$id[".write"];
  const bisa = (e, a, b) => boleh(tabel, e, a, b, ["tutupBuku"]) || boleh(satu, e, a, b, ["tutupBuku", "2026-08"], { $id: "2026-08" });
  assert.equal(bisa("a@x.com", kunci, {}), true);
  assert.equal(bisa("m@x.com", kunci, {}), false);
  assert.equal(bisa("m@x.com", {}, kunci), true);
  assert.equal(bisa("s@x.com", {}, kunci), false);
  const s = S.saldoAkunBulanan.$bulan.$kode[".write"];
  const saldo = { saldoAkunBulanan: { "2026-08": { 101: { saldoAkhir: 1 } } } }, p = ["saldoAkunBulanan", "2026-08", "101"];
  assert.equal(boleh(s, "m@x.com", saldo, {}, p), false);
  assert.equal(boleh(s, "m@x.com", {}, saldo, p), true);
  assert.equal(boleh(s, "a@x.com", saldo, {}, p), true);
});
