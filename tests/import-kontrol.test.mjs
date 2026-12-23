import test from "node:test";
import assert from "node:assert/strict";
import { tanggalImport, cariTokoImport, entriImport, sinkronTokoSetelahImport } from "../src/lib/importKontrol.js";
import { bangunBarisJurnalKontrol } from "../src/lib/akuntansiHelpers.js";

test("import: tanggal teks, serial Excel, Date, dan yang tidak valid", () => {
  assert.equal(tanggalImport("2026-12-23"), "2026-12-23");
  assert.equal(tanggalImport(46379), "2026-12-23");
  assert.equal(tanggalImport(46379.9), "2026-12-23");
  assert.equal(tanggalImport(new Date(2026, 11, 23)), "2026-12-23");
  for (const x of ["23/12/2026", "2026-02-30", "2026-13-01", 5, "", null]) assert.equal(tanggalImport(x), "");
});

test("import: nama toko kembar wajib dibedakan lewat kode", () => {
  const toko = [{ id: "a", nama: "Berkah", kode: "A1" }, { id: "b", nama: "berkah ", kode: "B1" }];
  assert.equal(cariTokoImport(toko, "Berkah").alasan, "ganda");
  assert.equal(cariTokoImport(toko, "Berkah", "b1").toko.id, "b");
  assert.equal(cariTokoImport(toko, "Berkah", "Z9").alasan, "kode-salah");
  assert.equal(cariTokoImport(toko, "Lain").alasan, "tidak-ada");
});

test("import: toko di luar file tidak disentuh, penyesuaian ikut dihitung", () => {
  const produkAktif = [{ id: "p" }];
  const luar = { id: "x", stok_p: 99, produk_p: true };
  const db = {
    toko: [{ id: "a", stok_p: 0 }, luar],
    penyesuaian: [{ tokoId: "a", tanggal: "2026-12-24", jenis: "Tambah", jumlah_p: 3 }],
  };
  const kontrol = [
    { id: "1", tokoId: "a", tanggal: "2026-12-23", stok_p: 10 },
    { id: "2", tokoId: "a", tanggal: "2026-12-25", stok_p: 50, status: "menunggu" },
    { id: "3", tokoId: "x", tanggal: "2026-12-01", stok_p: 5 },
  ];
  const [a, x] = sinkronTokoSetelahImport({ db, produkAktif, kontrol, tokoIds: ["a"] });
  assert.equal(a.stok_p, 13);
  assert.deepEqual(a.produkIds, ["p"]);
  assert.equal(x, luar);
});

test("import: entri berlaku, menunggu dijurnal, dan jurnalnya seimbang", () => {
  const r = entriImport({ tokoId: "a", tanggal: "2026-12-23", terjual_p: 2 }, { id: "1", createdBy: "admin@x.id", waktu: 1 });
  assert.equal(r.status, "disetujui");
  assert.equal(r.tindakLanjut, true);
  const baris = bangunBarisJurnalKontrol(r, [{ id: "p", harga: 10000, hargaModal: 4000 }]);
  const jumlah = (k) => baris.reduce((s, b) => s + b[k], 0);
  assert.ok(jumlah("debit") > 0);
  assert.equal(jumlah("debit"), jumlah("kredit"));
});
