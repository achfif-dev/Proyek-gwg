import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// exportUtils.js mengimpor xlsx/jspdf, jadi bagian ekspor WhatsApp dimuat lewat
// ekstraksi source (pola yang sama dengan export.test.mjs).
const src = readFileSync(new URL("../src/lib/exportUtils.js", import.meta.url), "utf8");
const a = src.indexOf("const WA_MAX_CHARS");
const b = src.indexOf("export async function exportWhatsApp");
assert.ok(a > 0 && b > a, "blok ekspor WhatsApp harus ada di exportUtils.js");
const blok = src.slice(a, b).replace("export function buildWhatsAppText", "function buildWhatsAppText");
const mNol = src.match(/export function adalahNol\(v\) \{[\s\S]*?\n\}/);
assert.ok(mNol, "adalahNol harus ada di exportUtils.js");
const adalahNol = new Function(mNol[0].replace("export function", "return function") + "")();
const buildWhatsAppText = new Function("BRAND_NAME", "adalahNol", blok + "\nreturn buildWhatsAppText;")("GWG Test", adalahNol);

const cols = [
  { key: "id", label: "ID" },
  { key: "tokoNama", label: "Toko" },
  { key: "wilayahNama", label: "Wilayah" },
  { key: "tanggal", label: "Tanggal" },
  { key: "catatan", label: "Catatan" },
];

test("kartu bernomor, kolom ID dilewati, nilai kosong tidak tampil", () => {
  const t = buildWhatsAppText([
    { id: "K-1", tokoNama: "Toko A", wilayahNama: "WIL-001", tanggal: "2026-12-05", catatan: "" },
    { id: "K-2", tokoNama: "Toko B", wilayahNama: "WIL-001", tanggal: "2026-12-06", catatan: "baris 1\nbaris 2" },
  ], cols, "Kontrol Bulanan");
  assert.ok(t.startsWith("*GWG Test*\n*Kontrol Bulanan*\n"));
  assert.ok(t.includes("Total: 2 data"));
  assert.ok(t.includes("*1. Toko A*\n• Wilayah: WIL-001\n• Tanggal: 2026-12-05"));
  assert.ok(!t.includes("K-1") && !t.includes("ID:"));
  assert.ok(!t.includes("Catatan: \n") && !/Catatan:\s*\n\*2/.test(t));
  assert.ok(t.includes("• Catatan: baris 1 baris 2"));
});

test("baris ringkasan di ujung dipisah jadi blok Ringkasan, bukan dihitung data", () => {
  const t = buildWhatsAppText([
    { id: "K-1", tokoNama: "Toko A", wilayahNama: "WIL-001", tanggal: "2026-12-05", catatan: "ok" },
    { id: "", tokoNama: "Total Revenue", wilayahNama: "Rp 1.000", tanggal: "", catatan: "" },
    { id: "", tokoNama: "Total Bonus (pcs)", wilayahNama: "3", tanggal: "", catatan: "" },
  ], cols, "Kontrol Bulanan");
  assert.ok(t.includes("Total: 1 data"));
  assert.ok(t.includes("*Ringkasan*\n• Total Revenue: Rp 1.000\n• Total Bonus (pcs): 3"));
  assert.ok(!t.includes("*2."));
});

test("tabel 2 kolom tidak hilang semua ke blok Ringkasan", () => {
  const t = buildWhatsAppText([{ a: "X", b: "1" }, { a: "Y", b: "2" }], [{ key: "a", label: "Nama" }, { key: "b", label: "Jumlah" }], "Mini");
  assert.ok(t.includes("Total: 2 data") && t.includes("*1. X*") && t.includes("*2. Y*"));
});

test("data besar dipotong di batas kartu dan diberi catatan", () => {
  const data = Array.from({ length: 3000 }, (_, i) => ({ id: "K" + i, tokoNama: "Toko " + i, wilayahNama: "W", tanggal: "2026-12-05", catatan: "x".repeat(40) }));
  const t = buildWhatsAppText(data, cols, "Besar");
  assert.ok(t.length <= 60000, "panjang " + t.length);
  assert.ok(/Dipotong: \d+ dari 3000 data/.test(t));
  assert.ok(!/\*\d+\. Toko \d+\*\n• Wilayah: W\n• Tanggal: 2026-12-05\n• Catatan: x{0,39}$/.test(t.split("\n\n_Dipotong")[0]), "kartu tidak boleh terpotong di tengah");
});

test("boolean jadi Ya/Tidak dan angka 0 tampil sebagai \"-\"", () => {
  const t = buildWhatsAppText([{ n: "A", aktif: true, stok: 0, x: "z" }], [{ key: "n", label: "Nama" }, { key: "aktif", label: "Aktif" }, { key: "stok", label: "Stok" }, { key: "x", label: "X" }], "T");
  assert.ok(t.includes("• Aktif: Ya") && t.includes("• Stok: -") && !t.includes("Stok: 0"));
});

test("adalahNol mengenali nol dan tidak salah kena angka lain", () => {
  for (const v of [0, "0", " 0 ", "Rp 0", "Rp. 0", "0,00", "0 pcs", "0%"]) assert.equal(adalahNol(v), true, String(v));
  for (const v of [1, "10", "Rp 100", "0,5", "A0", "", null, undefined, "-", 0.5, false]) assert.equal(adalahNol(v), false, String(v));
});

test("ringkasan WhatsApp: nilai 0 jadi \"-\", nilai kosong tetap dibuang", () => {
  const t = buildWhatsAppText([
    { id: "K1", tokoNama: "A", wilayahNama: "W", tanggal: "2026-12-05", catatan: "" },
    { id: "", tokoNama: "Total Bonus (pcs)", wilayahNama: "0", tanggal: "", catatan: "" },
  ], cols, "T");
  assert.ok(t.includes("• Total Bonus (pcs): -"));
  assert.ok(!t.includes("Catatan:"));
});
