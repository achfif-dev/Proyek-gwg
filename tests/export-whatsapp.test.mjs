import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// exportUtils.js mengimpor xlsx/jspdf, jadi bagian ekspor WhatsApp dimuat lewat
// ekstraksi source (pola yang sama dengan export.test.mjs).
const src = readFileSync(new URL("../src/lib/exportUtils.js", import.meta.url), "utf8");
const a = src.indexOf("const WA_PART_BYTES");
const b = src.indexOf("export async function exportWhatsApp");
assert.ok(a > 0 && b > a, "blok ekspor WhatsApp harus ada di exportUtils.js");
const blok = src.slice(a, b).replace("export function buildWhatsAppParts", "function buildWhatsAppParts").replace("export function buildWhatsAppText", "function buildWhatsAppText").replace(/export const /g, "const ");
const mNol = src.match(/export function adalahNol\(v\) \{[\s\S]*?\n\}/);
assert.ok(mNol, "adalahNol harus ada di exportUtils.js");
const adalahNol = new Function(mNol[0].replace("export function", "return function") + "")();
const { buildWhatsAppText, buildWhatsAppParts } = new Function("BRAND_NAME", "adalahNol", blok + "\nreturn { buildWhatsAppText, buildWhatsAppParts };")("GWG Test", adalahNol);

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

test("data besar dipecah jadi beberapa bagian tanpa ada data yang hilang", () => {
  const data = Array.from({ length: 3000 }, (_, i) => ({ id: "K" + i, tokoNama: "Toko " + i, wilayahNama: "W", tanggal: "2026-12-05", catatan: "x".repeat(40) }));
  data.push({ id: "", tokoNama: "Total Revenue", wilayahNama: "Rp 9" });
  const parts = buildWhatsAppParts(data, cols, "Besar", undefined, "kartu");
  assert.ok(parts.length > 1, "harus > 1 bagian");
  parts.forEach(p => assert.ok(p.byte <= 4096, "bagian terlalu panjang: " + p.byte));
  // semua 3000 kartu ada, tepat sekali, urut
  const semua = parts.map(p => p.teks).join("\n");
  for (const n of [1, 1500, 3000]) assert.equal((semua.match(new RegExp("\\*" + n + "\\. Toko " + (n - 1) + "\\*", "g")) || []).length, 1, "kartu " + n);
  assert.equal(parts.reduce((s, p) => s + p.jumlah, 0), 3000);
  // rentang bersambung, header tahu posisinya, ringkasan hanya di bagian terakhir
  assert.equal(parts[0].dari, 1);
  for (let i = 1; i < parts.length; i++) assert.equal(parts[i].dari, parts[i - 1].sampai + 1);
  assert.equal(parts.at(-1).sampai, 3000);
  assert.ok(parts[0].teks.includes(`— bagian 1/${parts.length}`));
  assert.ok(parts.slice(0, -1).every(p => !p.teks.includes("*Ringkasan*")));
  assert.ok(parts.at(-1).teks.includes("*Ringkasan*\n• Total Revenue: Rp 9"));
});

test("data sedikit tetap 1 bagian tanpa label bagian", () => {
  const parts = buildWhatsAppParts([{ id: "K", tokoNama: "A", wilayahNama: "W", tanggal: "t", catatan: "c" }], cols, "Kecil");
  assert.equal(parts.length, 1);
  assert.ok(!parts[0].teks.includes("bagian"));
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

// ── Perbaikan terpotong ±4 KB ───────────────────────────────────────────
const kolKontrol = [
  { key: "id", label: "ID" }, { key: "tokoNama", label: "Toko" }, { key: "wilayahNama", label: "Wilayah" },
  { key: "ruteNama", label: "Rute" }, { key: "tanggal", label: "Tanggal" },
  { key: "stokRO", label: "Stok Roll On" }, { key: "jualRO", label: "Jual Roll On" },
  { key: "stok7500", label: "Stok Roll 7500" }, { key: "jual7500", label: "Jual Roll 7500" },
  { key: "rev", label: "Revenue (Rp)" }, { key: "status", label: "Status" },
];
const dataKontrol = (n) => Array.from({ length: n }, (_, i) => ({
  id: "K" + i, tokoNama: "Toko Sample " + i + " — é", wilayahNama: "Bangkalan selatan", ruteNama: "Bkls1", tanggal: "2026-06-30",
  stokRO: 24, jualRO: i % 7, rev: "Rp " + (i % 7) * 8 + ".000", status: i % 5 ? "Terjual" : "Toko Tutup",
  // data lama: field 7500 tidak ada (undefined); data baru: 0
  ...(i % 2 ? { stok7500: 0, jual7500: 0 } : {}),
}));

test("setiap bagian ≤ 4096 BYTE (bukan hanya karakter) dan berakhir dengan penanda", () => {
  const parts = buildWhatsAppParts(dataKontrol(2684), kolKontrol, "Kontrol Bulanan");
  assert.ok(parts.length > 1);
  const enc = new TextEncoder();
  parts.forEach((p, i) => {
    assert.ok(enc.encode(p.teks).length <= 4096, `bagian ${i + 1} = ${enc.encode(p.teks).length} byte`);
    assert.ok(p.teks.trimEnd().endsWith(`✔ akhir bagian ${i + 1}/${parts.length}`));
  });
  assert.equal(parts.reduce((s, p) => s + p.jumlah, 0), 2684);
});

test("format ringkas: seragam (0/kosong sama-sama dibuang) dan tidak ada baris dibelah", () => {
  const parts = buildWhatsAppParts(dataKontrol(300), kolKontrol, "Kontrol Bulanan");
  assert.equal(parts[0].format, "ringkas");
  const semua = parts.map(p => p.teks).join("\n");
  assert.ok(!semua.includes("Roll 7500"), "field nol/kosong tidak boleh muncul di mode ringkas");
  for (const n of [1, 150, 300]) assert.equal((semua.match(new RegExp("\\*" + n + "\\. Toko Sample " + (n - 1) + " ", "g")) || []).length, 1);
  assert.ok(!semua.includes("\uFFFD"));
});

test("data sedikit tetap format kartu, 1 bagian, penanda \"✔ selesai\"", () => {
  const parts = buildWhatsAppParts(dataKontrol(5), kolKontrol, "Kontrol Bulanan");
  assert.equal(parts.length, 1);
  assert.equal(parts[0].format, "kartu");
  assert.ok(parts[0].teks.trimEnd().endsWith("✔ selesai"));
  assert.ok(parts[0].teks.includes("• Wilayah: Bangkalan selatan"));
});

test("baris TOTAL & baris kosong pemisah masuk Ringkasan, bukan dihitung data/kartu kosong", () => {
  const kol = [{ key: "id", label: "ID" }, { key: "tokoNama", label: "Toko" }, { key: "rev", label: "Revenue (Rp)" }, { key: "status", label: "Status" }];
  const data = [
    { id: "K1", tokoNama: "A", rev: "Rp 8.000", status: "Terjual" },
    { id: "K2", tokoNama: "B", rev: "Rp 16.000", status: "Terjual" },
    { id: "", tokoNama: "", rev: "", status: "" },
    { id: "TOTAL", tokoNama: "═══ TOTAL KESELURUHAN ═══", rev: "Rp 24.000", status: "2 entri" },
    { id: "", tokoNama: "", rev: "", status: "" },
    { id: "", tokoNama: "Total Revenue", rev: "Rp 24.000" },
  ];
  const t = buildWhatsAppText(data, kol, "Kontrol");
  assert.ok(t.includes("Total: 2 data"));
  assert.ok(!t.includes("*3.") && !t.includes("*4."));
  assert.ok(t.includes("• ═══ TOTAL KESELURUHAN ═══: Rp 24.000 | 2 entri"));
});

test("gaya teks pada nilai Status; nama toko tetap tebal; legenda di kepala", () => {
  const kol = [{ key: "id", label: "ID" }, { key: "tokoNama", label: "Toko" }, { key: "tanggal", label: "Tanggal" }, { key: "statusLabel", label: "Status" }];
  const t = buildWhatsAppText([
    { id: "1", tokoNama: "Toko A", tanggal: "2026-12-05", statusLabel: "Terjual", waGaya: "tebal", waKet: "Terjual" },
    { id: "2", tokoNama: "Toko B", tanggal: "2026-12-05", statusLabel: "Tidak Terjual", waGaya: "miring", waKet: "Tidak Terjual" },
    { id: "3", tokoNama: "Toko *C_", tanggal: "2026-12-05", statusLabel: "Toko Tutup", waGaya: "coret", waKet: "Toko Tutup" },
    { id: "4", tokoNama: "Toko D", tanggal: "2026-12-05", statusLabel: "Bermasalah", waGaya: "mono", waKet: "Bermasalah" },
  ], kol, "Kontrol");
  assert.ok(t.includes("*1. Toko A*\n• Tanggal: 2026-12-05\n• Status: *Terjual*"));
  assert.ok(t.includes("*2. Toko B*") && t.includes("• Status: _Tidak Terjual_"));
  assert.ok(t.includes("• Status: ~Toko Tutup~"));
  assert.ok(t.includes("• Status: ```Bermasalah```"));
  assert.ok(t.includes("Keterangan: *Terjual* · _Tidak Terjual_ · ~Toko Tutup~ · ```Bermasalah```"));
});

test("format ringkas: nilai Status digayai, judul tetap tebal", () => {
  const kol = [{ key: "tokoNama", label: "Toko" }, { key: "statusLabel", label: "Status" }];
  const t = buildWhatsAppText([
    { tokoNama: "Toko A", statusLabel: "Tidak Terjual", waGaya: "miring", waKet: "Tidak Terjual" },
    { tokoNama: "Toko B", statusLabel: "Terjual", waGaya: "tebal", waKet: "Terjual" },
  ], kol, "T", 3800, "ringkas");
  assert.ok(t.includes("*1. Toko A* | Status: _Tidak Terjual_"));
  assert.ok(t.includes("*2. Toko B* | Status: *Terjual*"));
});

test("tanpa waGaya: tidak ada gaya tambahan & tidak ada baris Keterangan", () => {
  const t = buildWhatsAppText([{ tokoNama: "Toko A", statusLabel: "Terjual" }, { tokoNama: "Toko B", statusLabel: "Terjual" }], [{ key: "tokoNama", label: "Toko" }, { key: "statusLabel", label: "Status" }], "T");
  assert.ok(t.includes("*1. Toko A*\n• Status: Terjual") && !t.includes("Keterangan:"));
});
