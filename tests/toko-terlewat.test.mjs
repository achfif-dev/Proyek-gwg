import test from "node:test";
import assert from "node:assert/strict";
import { hitungTokoTerlewat } from "../src/lib/tokoTerlewat.js";

const HARI_INI = "2026-12-19";
const rute = [{ id: "R3", wilayahId: "W1" }, { id: "R5", wilayahId: "W1" }, { id: "R9", wilayahId: "W2" }];
const ids = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const buat = (prefix, ruteId, n, extra = {}) => ids(prefix, n).map((id) => ({ id, nama: `Toko ${id}`, ruteId, status: "Aktif", ...extra }));
const toko = [...buat("a", "R3", 10), ...buat("b", "R5", 10), ...buat("z", "R9", 6)];
const k = (tokoId, tanggal, extra = {}) => ({ id: `${tanggal}-${tokoId}`, tokoId, tanggal, createdBy: "sales@klien.com", ...extra });
const ks = (arr, tanggal, extra) => arr.map((id) => k(id, tanggal, extra));
// siklus sebelumnya: semua toko W1 & W2 dikontrol 1 Nov (jauh sebelum siklus berjalan)
const lama = [...ks([...ids("a", 10), ...ids("b", 10)], "2026-11-01"), ...ks(ids("z", 6), "2026-11-01")];
const jalan = (kontrol, opsi = {}) => hitungTokoTerlewat({ toko, kontrol: [...lama, ...kontrol], rute, hariIni: HARI_INI, ...opsi });
const idsTerlewat = (r) => r.grup.flatMap((g) => g.toko.map((t) => t.tokoId)).sort();

test("rute yang dikerjakan: toko yang tidak dikontrol → terlewat", () => {
  const r = jalan(ks(ids("a", 8), "2026-12-18"));
  assert.deepEqual(idsTerlewat(r), ["a10", "a9"]);
  assert.equal(r.grup[0].ruteId, "R3");
  assert.equal(r.grup[0].terkontrol, 8);
  assert.equal(r.grup[0].sisaSiklus, 10);
  assert.deepEqual(r.grup[0].sales, ["sales@klien.com"]);
  assert.equal(r.totalLalu, 2); assert.equal(r.totalHariIni, 0);
});

test("sebagian toko rute lain ikut dikontrol: rute lain TIDAK memicu alarm", () => {
  const r = jalan([...ks(ids("a", 8), "2026-12-18"), ...ks(["b1", "b2", "b3"], "2026-12-18")]); // 3 dari 10 = 30% < 50%
  assert.deepEqual(idsTerlewat(r), ["a10", "a9"]);
  assert.ok(r.grup.every((g) => g.ruteId === "R3"));
});

test("saat sales benar-benar memulai rute lain, toko yang sudah dikontrol bersama rute sebelumnya tidak dihitung", () => {
  const kontrol = [...ks(ids("a", 8), "2026-12-18"), ...ks(["b1", "b2", "b3"], "2026-12-18"), ...ks(["b4", "b5", "b6", "b7", "b8"], "2026-12-19")];
  const r = jalan(kontrol);
  const g5 = r.grup.find((g) => g.ruteId === "R5");
  assert.ok(g5, "rute 5 sudah dimulai, harus dievaluasi");
  assert.equal(g5.hariIni, true);
  assert.equal(g5.sisaSiklus, 7);          // b1–b3 sudah selesai di siklus → tersisa b4..b10
  assert.equal(g5.terkontrol, 5);
  assert.deepEqual(g5.toko.map((t) => t.tokoId).sort(), ["b10", "b9"]);
  assert.ok(!idsTerlewat(r).some((id) => ["b1", "b2", "b3"].includes(id)));
});

test("hilang sendiri: kontrol susulan (termasuk Toko Tutup) pada hari itu atau sesudahnya", () => {
  const dasar = ks(ids("a", 8), "2026-12-18");
  assert.equal(jalan([...dasar, k("a9", "2026-12-18", { catatanStatus: "tutup" }), k("a10", "2026-12-18", { catatanStatus: "tutup" })]).grup.length, 0);
  assert.equal(jalan([...dasar, ...ks(["a9", "a10"], HARI_INI)]).grup.length, 0);
});

test("hari ini ditandai berjalan; hanya hari yang sudah lewat dihitung final", () => {
  const r = jalan(ks(ids("a", 8), HARI_INI));
  assert.equal(r.grup[0].hariIni, true);
  assert.equal(r.totalHariIni, 2); assert.equal(r.totalLalu, 0);
});

test("rute yang baru separuh jalan (kurang dari ambang) belum dianggap dikerjakan", () => {
  assert.equal(jalan(ks(ids("a", 4), "2026-12-18")).grup.length, 0); // 40%
  assert.equal(jalan(ks(ids("a", 5), "2026-12-18")).grup.length, 1); // 50%
});

test("hanya 1 toko dikontrol di rute: bukan pekerjaan rute", () => {
  assert.equal(jalan([k("a1", "2026-12-18")]).grup.length, 0);
});

test("toko yang sudah dikontrol di siklus berjalan (hari lebih awal) tidak dianggap pending lagi", () => {
  // 16 Des: a1..a3 sudah selesai; 18 Des: a4..a8 dikerjakan → pending 18 Des = a4..a10 (7), terkontrol 5 (71%), terlewat a9,a10
  const r = jalan([...ks(["a1", "a2", "a3"], "2026-12-16"), ...ks(["a4", "a5", "a6", "a7", "a8"], "2026-12-18")]);
  const g = r.grup.find((x) => x.tanggal === "2026-12-18");
  assert.equal(g.sisaSiklus, 7);
  assert.deepEqual(g.toko.map((t) => t.tokoId).sort(), ["a10", "a9"]);
});

test("toko yang hanya dikontrol di siklus LAMA tetap pending di siklus baru", () => {
  const r = jalan(ks(ids("a", 8), "2026-12-18"));
  assert.equal(r.grup[0].toko.every((t) => t.terakhir === "2026-11-01"), true);
});

test("kontrol menunggu dihitung kunjungan, ditolak tidak", () => {
  const dasar = ks(ids("a", 8), "2026-12-18");
  assert.equal(jalan([...dasar, k("a9", "2026-12-18", { status: "menunggu" }), k("a10", "2026-12-18", { status: "menunggu" })]).grup.length, 0);
  assert.deepEqual(idsTerlewat(jalan([...dasar, k("a9", "2026-12-18", { status: "ditolak" }), k("a10", "2026-12-18")])), ["a9"]);
});

test("toko nonaktif, toko baru, dan toko terdaftar di tengah siklus tidak dihitung", () => {
  const t2 = [...toko, { id: "n1", nama: "Nonaktif", ruteId: "R3", status: "Nonaktif" }, { id: "n2", nama: "Baru", ruteId: "R3", status: "Baru" },
    { id: "n3", nama: "Daftar kemudian", ruteId: "R3", status: "Aktif", tanggalMasuk: "2026-12-18" }];
  const r = hitungTokoTerlewat({ toko: t2, kontrol: [...lama, ...ks(ids("a", 10), "2026-12-18")], rute, hariIni: HARI_INI });
  assert.equal(r.grup.length, 0);
});

test("toko Aktif yang belum pernah dikontrol sama sekali ikut terlewat", () => {
  const t2 = [...toko, { id: "q1", nama: "Tak pernah", ruteId: "R3", status: "Aktif" }];
  const r = hitungTokoTerlewat({ toko: t2, kontrol: [...lama, ...ks(ids("a", 10), "2026-12-18")], rute, hariIni: HARI_INI });
  assert.deepEqual(idsTerlewat(r), ["q1"]);
  assert.equal(r.grup[0].toko[0].terakhir, null);
});

test("jendela hari dan satu toko hanya muncul sekali (hari terbaru)", () => {
  assert.equal(jalan(ks(ids("a", 8), "2026-12-10")).grup.length, 0);
  const r = jalan([...ks(ids("a", 8), "2026-12-17"), ...ks(ids("a", 8), "2026-12-18")]);
  assert.equal(r.grup.reduce((s, g) => s + g.toko.length, 0), 2);
});

test("batasan wilayah", () => {
  assert.equal(jalan(ks(ids("a", 8), "2026-12-18"), { wilayahIds: ["W2"] }).grup.length, 0);
  assert.equal(jalan(ks(ids("a", 8), "2026-12-18"), { wilayahIds: ["W1"] }).grup.length, 1);
});
