import test from "node:test";
import assert from "node:assert/strict";
import { alasanTidakBolehArsip, jalankanArsip, jalankanPulihkanArsip } from "../src/lib/arsip.js";
import { BASE } from "../src/lib/backupRestore.js";

const salin = (v) => v === undefined ? null : JSON.parse(JSON.stringify(v));
function palsu(awal) {
  const pohon = { ...salin(awal) };
  const kunci = (p) => p.replace(BASE, "").split("/").filter(Boolean);
  const get = (k) => k.reduce((n, x) => n?.[x], pohon);
  const set = (k, v) => {
    let n = pohon;
    k.slice(0, -1).forEach(x => { n = n[x] = n[x] || {}; });
    if (v === null) delete n[k.at(-1)]; else n[k.at(-1)] = salin(v);
  };
  const fb = { rtdb: null, ref: (_, p) => p,
    get: async (p) => { const v = salin(get(kunci(p))); return { val: () => v }; },
    set: async (p, v) => set(kunci(p), v),
    update: async (p, u) => Object.entries(u).forEach(([a, v]) => set([...kunci(p), ...a.split("/")], v)) };
  const file = {};
  const drive = { unggah: async (_, o) => { file.f = salin(o); return { id: "f" }; },
    unduh: async () => salin(file.f), hapus: async () => { delete file.f; } };
  return { pohon, fb, drive, file };
}
const isi = { kontrol: { 2025: { K1: { id: "K1", tokoId: "T", tanggal: "2025-03-01" } } } };
const opsi = { jenis: "kontrol", year: "2025", namaFile: "x" };

test("syarat arsip", () => {
  const now = new Date(2027, 3, 1);
  const januari = new Date(2027, 0, 1);
  assert.ok(alasanTidakBolehArsip("kontrol", "2026", { now: januari, mulaiAkuntansi: "2027-01-01" }));
  assert.ok(alasanTidakBolehArsip("kontrol", "2027", { now }));
  assert.equal(alasanTidakBolehArsip("kontrol", "2026", { now }), null);
  assert.equal(alasanTidakBolehArsip("kontrol", "2025", { now }), null);
  const tutupBuku = Array.from({ length: 12 }, (_, i) => ({ id: `2026-${String(i + 1).padStart(2, "0")}` }));
  assert.equal(alasanTidakBolehArsip("kontrol", "2026", { now, mulaiAkuntansi: "2026-01-01", tutupBuku }), null);
  assert.ok(alasanTidakBolehArsip("jurnalUmum", "2025", { now, records: [{ tanggal: "2025-05-02" }] }));
});

test("arsip lalu pulihkan mengembalikan data yang sama", async () => {
  const s = palsu(isi);
  assert.equal((await jalankanArsip(s.fb, s.drive, opsi)).ok, true);
  assert.equal(s.pohon.kontrol[2025], undefined);
  assert.equal((await jalankanPulihkanArsip(s.fb, s.drive, opsi)).ok, true);
  assert.deepEqual(s.pohon.kontrol[2025], isi.kontrol[2025]);
  assert.equal(s.pohon.kontrolArchiveIndex[2025], undefined);
});

test("dibatalkan bila data bertambah saat proses", async () => {
  const s = palsu(isi);
  const asli = s.drive.unduh;
  s.drive.unduh = async () => { s.pohon.kontrol[2025].K2 = { id: "K2" }; return asli(); };
  assert.equal((await jalankanArsip(s.fb, s.drive, opsi)).ok, false);
  assert.ok(s.pohon.kontrol[2025].K2 && s.pohon.kontrol[2025].K1);
  assert.equal(s.file.f, undefined);
});

test("dibatalkan bila isi file di Drive rusak", async () => {
  const s = palsu(isi);
  s.drive.unduh = async () => ({ data: {} });
  assert.equal((await jalankanArsip(s.fb, s.drive, opsi)).ok, false);
  assert.ok(s.pohon.kontrol[2025].K1);
});

test("arsip ulang ditolak selama file arsip lama masih tercatat", async () => {
  const s = palsu(isi);
  await jalankanArsip(s.fb, s.drive, opsi);
  s.pohon.kontrol = { 2025: { K9: { id: "K9" } } };
  assert.equal((await jalankanArsip(s.fb, s.drive, opsi)).ok, false);
  assert.ok(s.pohon.kontrol[2025].K9);
});
