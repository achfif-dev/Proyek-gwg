import test from "node:test";
import assert from "node:assert/strict";
import { bangunIndeksLokasi, lokasiPiutang, ringkasSisaPiutang } from "../src/lib/piutangLokasi.js";

// Skenario nyata (screenshot): 8 piutang otomatis (Pamekasan 568.000 + Sumenep 56.000) + 1 manual 92.000.
const db = {
  wilayah: [{ id: "W1", nama: "Pamekasan" }, { id: "W2", nama: "Sumenep" }, { id: "W3", nama: "Bangkalan selatan" }],
  rute: [{ id: "R1", nama: "Pmk1", wilayahId: "W1" }, { id: "R2", nama: "Smnp1", wilayahId: "W2" }, { id: "R3", nama: "Bkls1", wilayahId: "W3" }],
  toko: [
    { id: "T1", nama: "alfaruq dabuan Roll 24", ruteId: "R1" },
    { id: "T2", nama: "Wulandari Pakong Roll 24", ruteId: "R1" },
    { id: "T3", nama: "Bintang Dafa tambegu tengah roll24 B12", ruteId: "R2" },
  ],
  kontrol: [
    { id: "K1", tokoId: "T1", status: "disetujui" },
    { id: "K2", tokoId: "T2", status: "disetujui" },
    { id: "K3", tokoId: "T3", status: "disetujui", piutangId: "HP3" },
    // pelunasan lewat kolom Tagihan Lama di kunjungan berikutnya T1: melunasi HP1 sebesar 14.000
    { id: "K9", tokoId: "T1", status: "disetujui", tagihanLama: 14000, alokasiTagihanLama: [{ id: "HP1", jumlah: 14000 }] },
    // entri menunggu TIDAK boleh dihitung
    { id: "K10", tokoId: "T2", status: "menunggu", alokasiTagihanLama: [{ id: "HP2", jumlah: 50000 }] },
  ],
  hutangPiutang: [],
};
const KAT = "Piutang Toko/Konsinyasi";
const hp = [
  { id: "HP1", tipe: "piutang", kategori: KAT, pihak: "alfaruq dabuan Roll 24", nominalAwal: 14000, terbayar: 14000, sumberKontrolId: "K1" },
  { id: "HP2", tipe: "piutang", kategori: KAT, pihak: "Wulandari Pakong Roll 24", nominalAwal: 100000, terbayar: 0, sumberKontrolId: "K2" },
  { id: "HP3", tipe: "piutang", kategori: KAT, pihak: "Bintang Dafa tambegu tengah roll24 B12", nominalAwal: 56000, terbayar: 20000, sumberKontrolId: "K3" },
  { id: "HPM", tipe: "piutang", kategori: KAT, pihak: "Barokah Rokkang Bkls1", nominalAwal: 92000, terbayar: 92000 },
];
db.hutangPiutang = hp;
const idx = bangunIndeksLokasi(db);

test("piutang otomatis dilacak lewat kontrol → toko → rute → wilayah", () => {
  const l = lokasiPiutang(hp[2], idx);
  assert.equal(l.wilayahNama, "Sumenep");
  assert.equal(l.ruteNama, "Smnp1");
  assert.equal(l.sumber, "kontrol");
  assert.equal(l.terlacak, true);
});

test("piutang manual tanpa wilayah → belum terlacak; setelah diisi → terlacak", () => {
  assert.equal(lokasiPiutang(hp[3], idx).terlacak, false);
  const l = lokasiPiutang({ ...hp[3], wilayahId: "W3", ruteId: "R3" }, idx);
  assert.equal(l.wilayahNama, "Bangkalan selatan");
  assert.equal(l.ruteNama, "Bkls1");
  assert.equal(l.sumber, "manual");
});

test("piutang manual dicocokkan lewat nama toko bila namanya unik", () => {
  const l = lokasiPiutang({ id: "X", tipe: "piutang", kategori: KAT, pihak: "  wulandari   pakong roll 24 " }, idx);
  assert.equal(l.wilayahNama, "Pamekasan");
});

test("rekonsiliasi: timbul − terbayar = sisa, dan terbayar dipecah kontrol vs Neraca", () => {
  const rows = db.kontrol.filter((k) => k.status !== "menunggu" && ["K1", "K2", "K3"].includes(k.id));
  const r = ringkasSisaPiutang({ rows, hutangPiutang: hp, db });
  assert.equal(r.timbulTercatat, 14000 + 100000 + 56000);
  assert.equal(r.sisa, 100000 + 36000);
  assert.equal(r.timbulTercatat - r.terbayar, r.sisa);
  assert.equal(r.terbayarKontrol, 14000);       // via kolom Tagihan Lama (K9)
  assert.equal(r.terbayarLain, 20000);          // via tombol Tagih / edit manual
  assert.equal(r.nBelumLunas, 2);
  assert.equal(r.manual.n, 1);                  // piutang manual terpisah, tidak ikut timbul
  assert.equal(r.manual.nTanpaWilayah, 1);
});

test("filter wilayah: piutang manual hanya ikut bila wilayahnya cocok", () => {
  const rows = [db.kontrol[2]]; // K3 Sumenep
  const sumenep = ringkasSisaPiutang({ rows, hutangPiutang: hp, db, filterWilayahId: "W2" });
  assert.equal(sumenep.manual.n, 0);
  assert.equal(sumenep.manual.nDikecualikanFilter, 1);
  const hpDiisi = hp.map((h) => (h.id === "HPM" ? { ...h, wilayahId: "W3" } : h));
  const bkl = ringkasSisaPiutang({ rows: [], hutangPiutang: hpDiisi, db, filterWilayahId: "W3" });
  assert.equal(bkl.manual.n, 1);
});

test("alokasi dari kontrol menunggu/ditolak tidak dihitung", () => {
  assert.equal(idx.alokasiKontrol.get("HP2") || 0, 0);
});
