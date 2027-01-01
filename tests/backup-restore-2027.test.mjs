import { alasanPenuh } from "../src/lib/sinkronDelta.js";
import { tandaUntuk } from "../src/lib/sinkronDelta.js";
import test from "node:test";
import assert from "node:assert/strict";
import { jalankanRestore, jalankanReset, simpanBackupCloud, bungkusFileBackup, jalankanJobs } from "../src/lib/backupRestore.js";

// Firebase tiruan: jurnal bulan terkunci tidak bisa ditulis/dihapus (seperti Rules).
function tiruan(shared) {
  const root = { s: JSON.parse(JSON.stringify(shared)) };
  const ps = (p) => p.replace(/^[a-z]+_data\/shared/, "s").replace(/^[a-z]+_data\//, "").split("/").filter(Boolean);
  const ambil = (p) => ps(p).reduce((o, k) => o?.[k], root) ?? null;
  const set = async (p, v) => {
    const a = ps(p);
    if (a[1] === "jurnalUmum" && a[3] && root.s.tutupBuku?.[(v || ambil(p))?.bulanKey]) throw new Error("PERMISSION_DENIED");
    let o = root; for (const k of a.slice(0, -1)) o = o[k] ??= {};
    if (v === null) delete o[a.at(-1)]; else o[a.at(-1)] = v;
  };
  return { rtdb: {}, ref: (_, p) => p, set, get: async (p) => ({ val: () => ambil(p) }), ambil,
    update: async (p, obj) => { for (const [k, v] of Object.entries(obj)) await set(`${p}/${k}`, v); },
    shallowKeys: async (p) => Object.keys(ambil(p) || {}) };
}
const J = { id: "J1", tanggal: "2026-12-20", bulanKey: "2026-12" };
const awal = { tutupBuku: { "2026-12": { id: "2026-12" } }, jurnalUmum: { 2026: { J1: J } },
  kontrol: { 2027: { K2: { id: "K2", tanggal: "2027-01-01" } } } };

test("restore: kunci tutup buku dibuka lalu dipasang lagi; tahun setelah backup dihapus", async () => {
  const fb = tiruan(awal);
  const r = await jalankanRestore(fb, { jurnalUmum: [J], tutupBuku: [{ id: "2026-12" }], pengaturan: [{ id: "foto", wajib: true }] }, { lengkap: true });
  assert.deepEqual(r.gagal, []);
  assert.ok(fb.ambil("gwg_data/shared/tutupBuku/2026-12"));
  assert.equal(fb.ambil("gwg_data/shared/kontrol/2027/K2"), null);
  assert.equal(fb.ambil("gwg_data/shared/pengaturan/foto").wajib, true);
});

test("restore backup lama tanpa pengaturan: pengaturan tidak diubah", async () => {
  const fb = tiruan({ pengaturan: { foto: { id: "foto" } } });
  await jalankanRestore(fb, { toko: [] });
  assert.ok(fb.ambil("gwg_data/shared/pengaturan/foto"));
});

test("reset berhasil walau ada bulan terkunci", async () => {
  const fb = tiruan(awal);
  assert.equal((await jalankanReset(fb)).ok, true);
  assert.equal(fb.ambil("gwg_data/shared/jurnalUmum/2026/J1"), null);
});

test("backup pengaman tidak menggusur backup harian", async () => {
  const fb = tiruan({});
  const simpan = (k, ts) => simpanBackupCloud(fb, { ts, data: {} }, k, 2, { jedaMs: 0 });
  await simpan("2026-12-30", "2026-12-30T01:00:00Z");
  await simpan("2026-12-31", "2026-12-31T01:00:00Z");
  await simpan("2027-01-01-090000-sebelum-restore", "2027-01-01T02:00:00Z");
  const keys = await fb.shallowKeys(`gwg_data/_backups`);
  assert.equal(keys.length, 3);
});

test("file backup: penanda versi tidak hilang saat dibaca", () => {
  const s = bungkusFileBackup({ ts: "t", versi: 2, jurnalUmumDikecualikan: false, data: {} }, "a.json");
  assert.equal(s.versi, 2);
  assert.equal(s.jurnalUmumDikecualikan, false);
});

test("tulis massal: satu update per paket, jatuh ke per record bila paket ditolak", async () => {
  let update = 0; const ditulis = [];
  const fb = { ref: (_, p) => p, set: async (p) => { if (p.endsWith("/x/3")) throw new Error("DITOLAK"); ditulis.push(p); },
    update: async (_, o) => { update++; if ("x/3" in o) throw new Error("DITOLAK"); } };
  const jobs = Array.from({ length: 6 }, (_, i) => ({ path: `x/${i}`, value: i }));
  const gagal = await jalankanJobs(fb, jobs, { paket: 3 });
  assert.equal(update, 2);
  assert.deepEqual(gagal.map(g => g.path), ["x/3"]);
  assert.equal(ditulis.length, 2);
});

test("lokasi kunjungan ikut sinkron inkremental", () => {
  assert.equal(tandaUntuk("lokasiKunjungan/K1", true), "_ubah/lokasiKunjungan/K1");
});

test("alasan unduh penuh terbaca", () => {
  assert.equal(alasanPenuh({ state: { v: 2, epoch: 1 }, epoch: 2, jumlahLokal: 1 }), "epoch berubah");
});
