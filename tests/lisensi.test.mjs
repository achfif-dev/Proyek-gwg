import test from "node:test";
import assert from "node:assert/strict";
import { hitungLisensi, susunLisensi, perpanjangSampai, HARI_MS, akhirHari, tanggalKeInput, inputKeAkhirHari } from "../src/lib/lisensi.js";

const NOW = new Date(2026, 11, 19, 10, 0, 0).getTime();

test("tanpa node lisensi: bebas, tidak diblokir", () => {
  for (const d of [null, undefined, "x"]) {
    const h = hitungLisensi(d, NOW);
    assert.equal(h.kode, "tidak-diatur"); assert.equal(h.terblokir, false); assert.equal(h.peringatan, false);
  }
});

test("alur waktu: aktif → segera → tenggang → berakhir", () => {
  const sampai = akhirHari(NOW + 30 * HARI_MS);
  const data = susunLisensi({ status: "aktif", aktifSampai: sampai, tenggangHari: 7 }, NOW);
  assert.equal(hitungLisensi(data, NOW).kode, "aktif");
  assert.equal(hitungLisensi(data, sampai - 3 * HARI_MS).kode, "segera");
  const t = hitungLisensi(data, sampai + 1000);
  assert.equal(t.kode, "tenggang"); assert.equal(t.terblokir, false);
  assert.equal(t.sisaTenggangHari, 7);
  const b = hitungLisensi(data, data.batas);
  assert.equal(b.kode, "berakhir"); assert.equal(b.terblokir, true);
});

test("nonaktifkan: batas = 1 (langsung ditolak), tanggal lama tetap tersimpan", () => {
  const data = susunLisensi({ status: "nonaktif", aktifSampai: NOW + 99 * HARI_MS }, NOW);
  assert.equal(data.batas, 1);
  const h = hitungLisensi(data, NOW);
  assert.equal(h.kode, "nonaktif"); assert.equal(h.terblokir, true);
});

test("tanpa tanggal + aktif: tidak ada batas (tanpa kedaluwarsa)", () => {
  const data = susunLisensi({ status: "aktif" }, NOW);
  assert.equal("batas" in data, false);
  assert.equal(hitungLisensi(data, NOW + 9999 * HARI_MS).terblokir, false);
});

test("UI terblokir persis saat Rules menolak (now >= batas)", () => {
  const data = { status: "aktif", aktifSampai: 1000, batas: 5000 };
  assert.equal(hitungLisensi(data, 4999).terblokir, false);
  assert.equal(hitungLisensi(data, 5000).terblokir, true);
});

test("status 'nonaktif' tanpa batas tidak memblokir UI (Rules yang menentukan)", () => {
  assert.equal(hitungLisensi({ status: "nonaktif" }, NOW).terblokir, false);
});

test("perpanjang dari yang lebih akhir", () => {
  const lama = NOW + 10 * HARI_MS;
  assert.equal(perpanjangSampai(lama, 30, NOW), akhirHari(lama + 30 * HARI_MS));      // bayar lebih awal: tidak rugi hari
  assert.equal(perpanjangSampai(NOW - 50 * HARI_MS, 30, NOW), akhirHari(NOW + 30 * HARI_MS)); // telat: mulai hari ini
  assert.equal(perpanjangSampai(undefined, 30, NOW), akhirHari(NOW + 30 * HARI_MS));
});

test("tenggang dibatasi 0..90 dan pesan dipotong 300", () => {
  assert.equal(susunLisensi({ tenggangHari: 999 }, NOW).tenggangHari, 90);
  assert.equal(susunLisensi({ tenggangHari: -5 }, NOW).tenggangHari, 0);
  assert.equal(susunLisensi({ pesan: "x".repeat(500) }, NOW).pesan.length, 300);
  assert.equal("pesan" in susunLisensi({ pesan: "  " }, NOW), false);
});

test("konversi tanggal input", () => {
  const ts = inputKeAkhirHari("2027-01-31");
  assert.equal(tanggalKeInput(ts), "2027-01-31");
  assert.equal(inputKeAkhirHari(""), null);
  assert.equal(inputKeAkhirHari("bukan-tanggal"), null);
});
