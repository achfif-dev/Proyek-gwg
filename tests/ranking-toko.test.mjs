import test from "node:test";
import assert from "node:assert/strict";
import { hitungRankingToko, batasPeriodeRanking, labelPeriodeRanking, tglLokal } from "../src/lib/rankingToko.js";

const kj = (id, tokoId, tanggal, terjual, extra = {}) => ({
  id, tokoId, tanggal, totalTerjual: terjual, totalRev: terjual * 1000, totalBonus: 0,
  tokoNama: `Toko ${tokoId}`, ruteNama: "R1", wilayahNama: "W1", wilayahId: "w1",
  terjual_B35: terjual, ...extra,
});

// A: 3 kunjungan, 0 terjual semua | B: 2 kunjungan, laris | C: 1 kunjungan, 5 pcs
// D: 4 kunjungan (2 tutup), 0 terjual | E: wilayah lain
const kontrol = [
  kj("1", "A", "2026-10-05", 0), kj("2", "A", "2026-11-05", 0), kj("3", "A", "2026-12-05", 0),
  kj("4", "B", "2026-11-06", 30), kj("5", "B", "2026-12-06", 20),
  kj("6", "C", "2026-12-07", 5),
  kj("7", "D", "2026-10-08", 0, { catatanStatus: "tutup" }), kj("8", "D", "2026-11-08", 0, { catatanStatus: "tutup" }),
  kj("9", "D", "2026-11-20", 0), kj("10", "D", "2026-12-08", 0, { catatanStatus: "terjual" }),
  kj("11", "E", "2026-12-09", 9, { wilayahId: "w2", wilayahNama: "W2" }),
  { id: "x", tanggal: "2026-12-01", totalTerjual: 99 }, // tanpa tokoId → diabaikan
];
const ids = (rows) => rows.map(r => r.tokoId);
const base = { kontrol, produkIds: ["B35"] };

test("tanpa filter: urut terjual terbanyak, rank berurutan, entri tanpa tokoId diabaikan", () => {
  const rows = hitungRankingToko(base);
  assert.deepEqual(ids(rows), ["B", "E", "C", "A", "D"]); // seri 0 pcs → urut nama
  assert.equal(rows[0].tokoId, "B");
  assert.equal(rows[0].totalTerjual, 50);
  assert.equal(rows[0].terjual_B35, 50);
  assert.deepEqual(rows.map(r => r.rank), rows.map((_, i) => i + 1));
  assert.ok(!ids(rows).includes(undefined));
});

test("kunjungan tepat 3 + tidak ada penjualan → toko A saja", () => {
  const rows = hitungRankingToko({ ...base, kunjunganOp: "tepat", kunjunganN: 3, penjualanOp: "nol" });
  assert.deepEqual(ids(rows), ["A"]);
  assert.equal(rows[0].nolBeruntun, 3);
  assert.equal(rows[0].kunjunganNol, 3);
});

test("kunjungan minimal 3 & maksimal 2", () => {
  assert.deepEqual(ids(hitungRankingToko({ ...base, kunjunganOp: "min", kunjunganN: 3 })).sort(), ["A", "D"]);
  assert.deepEqual(ids(hitungRankingToko({ ...base, kunjunganOp: "maks", kunjunganN: 1 })).sort(), ["C", "E"]);
});

test("filter produk terjual: ada, minimal, maksimal", () => {
  assert.deepEqual(ids(hitungRankingToko({ ...base, penjualanOp: "ada" })).sort(), ["B", "C", "E"]);
  assert.deepEqual(ids(hitungRankingToko({ ...base, penjualanOp: "min", penjualanN: 10 })).sort(), ["B"]);
  assert.deepEqual(ids(hitungRankingToko({ ...base, penjualanOp: "maks", penjualanN: 5, kunjunganOp: "min", kunjunganN: 1 })).sort(), ["A", "C", "D"]);
});

test("nilai N kosong/bukan angka → filter tidak diterapkan (tidak menghapus semua baris)", () => {
  assert.equal(hitungRankingToko({ ...base, kunjunganOp: "tepat", kunjunganN: "" }).length, 5);
  assert.equal(hitungRankingToko({ ...base, penjualanOp: "min", penjualanN: "abc" }).length, 5);
});

test("hitungKunjungan=buka: kunjungan tutup/bermasalah tidak dihitung, jumlah status tetap tercatat", () => {
  const semua = hitungRankingToko(base).find(r => r.tokoId === "D");
  assert.equal(semua.jumlahKunjungan, 4);
  const buka = hitungRankingToko({ ...base, hitungKunjungan: "buka" }).find(r => r.tokoId === "D");
  assert.equal(buka.jumlahKunjungan, 2); // yang berstatus "tutup" dibuang; "terjual" (tidak terjual) tetap dihitung
  assert.equal(buka.jumlahTutup, 2);
  assert.equal(buka.jumlahTidakTerjual, 1);
});

test("rentang tanggal custom membatasi kunjungan", () => {
  const rows = hitungRankingToko({ ...base, periode: { dari: "2026-12-01", sampai: "2026-12-31" } });
  const a = rows.find(r => r.tokoId === "A");
  assert.equal(a.jumlahKunjungan, 1);
  assert.ok(!ids(rows).includes("Z"));
  const b = hitungRankingToko({ ...base, periode: { dari: "2026-11-10", sampai: "2026-11-30" } });
  assert.deepEqual(ids(b), ["D"]); // hanya kunjungan 20 Nov
});

test("filter wilayah", () => {
  assert.deepEqual(ids(hitungRankingToko({ ...base, filterWilayah: "w2" })), ["E"]);
});

test("urut asc (terendah) & urut revenue/kunjungan", () => {
  const asc = hitungRankingToko({ ...base, arah: "asc" });
  assert.equal(asc[asc.length - 1].tokoId, "B");
  assert.equal(hitungRankingToko({ ...base, urut: "kunjungan" })[0].tokoId, "D");
  assert.equal(hitungRankingToko({ ...base, urut: "revenue" })[0].tokoId, "B");
});

test("sertakanTanpaKunjungan: toko aktif tanpa kunjungan muncul (0), Non-Aktif & wilayah lain tidak", () => {
  const toko = [
    { id: "A", nama: "Toko A", ruteId: "r1", status: "Aktif" },
    { id: "F", nama: "Toko F", ruteId: "r1", status: "Aktif" },
    { id: "G", nama: "Toko G", ruteId: "r1", status: "Non-Aktif" },
    { id: "H", nama: "Toko H", ruteId: "r2", status: "Baru" },
  ];
  const rute = [{ id: "r1", nama: "R1", wilayahId: "w1" }, { id: "r2", nama: "R2", wilayahId: "w2" }];
  const wilayah = [{ id: "w1", nama: "W1" }, { id: "w2", nama: "W2" }];
  const rows = hitungRankingToko({ ...base, toko, rute, wilayah, filterWilayah: "w1", sertakanTanpaKunjungan: true, kunjunganOp: "tepat", kunjunganN: 0 });
  assert.deepEqual(ids(rows), ["F"]);
  assert.equal(rows[0].jumlahKunjungan, 0);
  assert.equal(rows[0].wilayahNama, "W1");
  // tanpa opsi → F tidak muncul
  assert.ok(!ids(hitungRankingToko({ ...base, toko, rute, wilayah, filterWilayah: "w1" })).includes("F"));
});

test("nolBeruntun hanya menghitung kunjungan nol di ujung (terbaru)", () => {
  const k = [kj("a", "T", "2026-10-01", 5), kj("b", "T", "2026-11-01", 0), kj("c", "T", "2026-12-01", 0)];
  const r = hitungRankingToko({ kontrol: k })[0];
  assert.equal(r.nolBeruntun, 2);
  assert.equal(r.kunjunganTerjual, 1);
  assert.equal(r.terakhirTerjual, "2026-10-01");
  assert.equal(r.terakhirDikunjungi, "2026-12-01");
});

test("batas periode memakai bulan LOKAL (regresi bug toISOString di WIB)", () => {
  const now = new Date(2026, 11, 12); // 12 Des 2026 lokal
  assert.deepEqual(batasPeriodeRanking("3bulan", {}, now), { dari: "2026-10-01", sampai: "" });
  assert.deepEqual(batasPeriodeRanking("6bulan", {}, now), { dari: "2026-07-01", sampai: "" });
  assert.deepEqual(batasPeriodeRanking("tahunIni", {}, now), { dari: "2026-01-01", sampai: "" });
  assert.deepEqual(batasPeriodeRanking("semua", {}, now), { dari: "", sampai: "" });
  assert.deepEqual(batasPeriodeRanking("custom", { dari: "2026-11-01", sampai: "2026-11-30" }, now), { dari: "2026-11-01", sampai: "2026-11-30" });
  assert.equal(tglLokal(new Date(2026, 0, 1)), "2026-01-01");
  assert.match(labelPeriodeRanking("custom", { dari: "2026-11-01", sampai: "2026-11-30" }), /2026-11-01 s\/d 2026-11-30/);
});

test("tglLokal (format.js) memakai tanggal lokal, bukan UTC", async () => {
  const { tglLokal: t } = await import("../src/lib/format.js");
  assert.equal(t(new Date(2026, 11, 1, 0, 30)), "2026-12-01"); // 1 Des 00:30 lokal tetap 1 Des
  assert.equal(t(new Date(2026, 0, 31, 23, 59)), "2026-01-31");
  assert.match(t(), /^\d{4}-\d{2}-\d{2}$/);
});
