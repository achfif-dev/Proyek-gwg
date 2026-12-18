import test from "node:test";
import assert from "node:assert/strict";
import { tanggunganRusak, nilaiRusak, nilaiTagihanRusak, bangunBarisRusak, rencanaPiutangRusak, rusakButuhTinjauan } from "../src/lib/rusakTanggungan.js";
import { perubahanSales } from "../src/lib/editKontrolSales.js";
import { bangunBarisJurnalKontrol, validateJurnal } from "../src/lib/akuntansiHelpers.js";

const P = [{ id: "A", harga: 10000, hargaModal: 6000 }, { id: "B", harga: 25000, hargaModal: 15000 }];

test("tanpa pilihan = tidak dibayar: tidak ada tagihan dan jurnal lama tidak berubah", () => {
  const rec = { terjual_A: 2, rusak_A: 3, rusak_B: 1 };
  assert.equal(tanggunganRusak(rec), "tidak");
  assert.equal(tanggunganRusak({ rusakTanggungan: "aneh" }), "tidak");
  assert.equal(nilaiRusak(rec, P), 55000);
  assert.equal(nilaiTagihanRusak(rec, P), 0);
  assert.deepEqual(bangunBarisRusak(rec, P), []);
  const baris = bangunBarisJurnalKontrol(rec, P);
  assert.equal(baris.some(b => b.akun === "4103"), false);
});

test("dibayar toko → Dr 1102 / Kr 4103, dibayar sales → Dr 1103 / Kr 4103, jurnal tetap seimbang", () => {
  const base = { terjual_A: 2, rusak_A: 3, rusak_B: 1 };
  for (const [jenis, akun] of [["toko", "1102"], ["sales", "1103"]]) {
    const baris = bangunBarisJurnalKontrol({ ...base, rusakTanggungan: jenis }, P);
    assert.ok(baris.some(b => b.akun === akun && b.debit === 55000));
    assert.ok(baris.some(b => b.akun === "4103" && b.kredit === 55000));
    assert.equal(validateJurnal(baris).ok, true);
  }
});

test("entri hanya berisi produk rusak (tanpa penjualan) tetap menghasilkan jurnal tagihan", () => {
  const baris = bangunBarisJurnalKontrol({ rusak_B: 2, rusakTanggungan: "toko" }, P);
  assert.equal(validateJurnal(baris).ok, true);
  assert.equal(bangunBarisJurnalKontrol({ rusak_B: 2 }, P), null);
});

test("rencana piutang: buat, ubah, hapus, dan perlindungan piutang yang sudah dicicil", () => {
  const rec = { id: "K1", tanggal: "2026-12-18", salesPelapor: "Budi", rusak_A: 2, rusakTanggungan: "sales" };
  const o = { namaToko: "Toko X", idBaru: "HPR-K1" };
  const buat = rencanaPiutangRusak(rec, P, { ...o, piutang: null });
  assert.equal(buat.aksi, "buat");
  assert.equal(buat.data.kategori, "Piutang Karyawan");
  assert.equal(buat.data.pihak, "Budi");
  assert.equal(buat.data.nominalAwal, 20000);
  const ubah = rencanaPiutangRusak({ ...rec, rusakTanggungan: "toko", rusak_A: 3 }, P, { ...o, piutang: { id: "HPR-K1", terbayar: 0, kategori: "Piutang Karyawan" } });
  assert.equal(ubah.aksi, "ubah");
  assert.equal(ubah.data.kategori, "Piutang Toko/Konsinyasi");
  assert.equal(ubah.data.nominalAwal, 30000);
  const dicicil = rencanaPiutangRusak({ ...rec, rusakTanggungan: "toko" }, P, { ...o, piutang: { id: "HPR-K1", terbayar: 5000, kategori: "Piutang Karyawan" } });
  assert.equal(dicicil.data.kategori, undefined);
  assert.equal(dicicil.pihakTerkunci, true);
  assert.equal(rencanaPiutangRusak({ ...rec, rusakTanggungan: "tidak" }, P, { ...o, piutang: { id: "HPR-K1", terbayar: 0 } }).aksi, "hapus");
  assert.equal(rencanaPiutangRusak({ ...rec, rusakTanggungan: "tidak" }, P, { ...o, piutang: { id: "HPR-K1", terbayar: 5000 } }).aksi, "tidak-ada");
  assert.equal(rencanaPiutangRusak({ ...rec, rusakTanggungan: "tidak" }, P, { ...o, piutang: null }).aksi, "tidak-ada");
});

test("rusakButuhTinjauan: hanya bila ada pcs rusak DAN diajukan dibayar", () => {
  assert.equal(rusakButuhTinjauan({ rusak_A: 2 }, P), false);
  assert.equal(rusakButuhTinjauan({ rusak_A: 2, rusakTanggungan: "tidak" }, P), false);
  assert.equal(rusakButuhTinjauan({ rusakTanggungan: "toko" }, P), false); // tanpa pcs rusak
  assert.equal(rusakButuhTinjauan({ rusak_B: 1, rusakTanggungan: "toko" }, P), true);
  assert.equal(rusakButuhTinjauan({ rusak_A: 1, rusakTanggungan: "sales" }, P), true);
});

test("perubahanSales: rusakTanggungan ikut terkirim; tinjau=true menahan persetujuan otomatis walau Sales bebas persetujuan", () => {
  const rec = { id: "k1", status: "menunggu", tanggal: "2026-09-10", rusak_A: 0 };
  const payload = { tanggal: "2026-09-10", rusak_A: 2, rusakTanggungan: "toko", status: "disetujui" };
  const biasa = perubahanSales(rec, payload, { tanpaPersetujuan: true });
  assert.equal(biasa.status, "disetujui"); // perilaku lama bagi Sales tanpa persetujuan
  const tinjau = perubahanSales(rec, payload, { tanpaPersetujuan: true, tinjau: true });
  assert.equal(tinjau.rusakTanggungan, "toko");
  assert.equal(tinjau.rusak_A, 2);
  assert.equal(tinjau.status, undefined);
  assert.equal(tinjau.tindakLanjut, undefined);
});
