// Logika murni (tanpa React/Firebase) untuk:
//  1) menelusuri WILAYAH + RUTE sebuah piutang (supaya daftar Hutang/Piutang di Neraca
//     bisa dicocokkan dengan Rekap per wilayah), dan
//  2) merekonsiliasi "Piutang Timbul (kotor)" di Rekap dengan "Sisa Piutang" di Neraca.
//
// Kenapa perlu: "Piutang Timbul" di Rekap adalah ARUS KOTOR dari baris kontrol (setoran kurang +
// produk rusak) dan tidak pernah turun saat piutang dilunasi, sedangkan Neraca menampilkan SISA
// (nominalAwal − terbayar). Dua angka itu memang beda; helper ini menjembatani keduanya.
//
// Aturan lokasi (sama dengan cara Rekap/Kontrol membaca lokasi: lewat toko SAAT INI,
// bukan snapshot di record kontrol):
//  - piutang otomatis (sumberKontrolId): kontrol asal → toko → rute → wilayah.
//    Kalau kontrol asal tidak termuat (tahun lain) → cocokkan nama toko (pihak).
//  - piutang manual: pakai wilayahId/ruteId yang diisi admin di form (kalau ada);
//    kalau kosong → cocokkan nama toko (pihak) HANYA bila nama itu unik.
//  - tidak ketemu → terlacak:false ("belum ada wilayah").

import { KATEGORI_PIUTANG_TOKO, kontrolAktif } from "./tagihanLamaHelpers.js";

const num = (v) => Number(v) || 0;
const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

// Indeks sekali bangun (O(n)) supaya tabel besar tidak melakukan find() berulang.
export function bangunIndeksLokasi(db) {
  const toko = db?.toko || [];
  const rute = db?.rute || [];
  const wilayah = db?.wilayah || [];
  const kontrol = db?.kontrol || [];

  const tokoById = new Map(toko.map((t) => [t.id, t]));
  const ruteById = new Map(rute.map((r) => [r.id, r]));
  const wilayahById = new Map(wilayah.map((w) => [w.id, w]));
  const kontrolById = new Map(kontrol.map((k) => [k.id, k]));

  // nama toko → daftar toko (untuk memastikan nama unik)
  const tokoByNama = new Map();
  toko.forEach((t) => {
    const key = norm(t.nama);
    if (!key) return;
    if (!tokoByNama.has(key)) tokoByNama.set(key, []);
    tokoByNama.get(key).push(t);
  });

  // piutangId → total yang dilunasi lewat "Tagihan Lama" di form Kontrol (alokasiTagihanLama).
  // Hanya kontrol final (bukan menunggu/ditolak) yang dihitung — sama dengan kontrolAktif().
  const alokasiKontrol = new Map();
  kontrol.forEach((k) => {
    if (!kontrolAktif(k) || !Array.isArray(k.alokasiTagihanLama)) return;
    k.alokasiTagihanLama.forEach((a) => {
      if (!a?.id) return;
      alokasiKontrol.set(a.id, (alokasiKontrol.get(a.id) || 0) + num(a.jumlah));
    });
  });

  return { tokoById, ruteById, wilayahById, kontrolById, tokoByNama, alokasiKontrol };
}

function dariToko(toko, idx) {
  if (!toko) return null;
  const rute = idx.ruteById.get(toko.ruteId) || null;
  const wilayah = rute ? idx.wilayahById.get(rute.wilayahId) || null : null;
  return {
    tokoId: toko.id, tokoNama: toko.nama || "",
    ruteId: rute?.id || "", ruteNama: rute?.nama || "",
    wilayahId: wilayah?.id || rute?.wilayahId || "", wilayahNama: wilayah?.nama || "",
  };
}

function dariTokoByNama(pihak, idx) {
  const hit = idx.tokoByNama.get(norm(pihak));
  return hit && hit.length === 1 ? dariToko(hit[0], idx) : null;
}

function dariFieldManual(h, idx) {
  const rute = h.ruteId ? idx.ruteById.get(h.ruteId) || null : null;
  const wilayahId = h.wilayahId || rute?.wilayahId || "";
  const wilayah = wilayahId ? idx.wilayahById.get(wilayahId) || null : null;
  if (!rute && !wilayah) return null;
  return {
    tokoId: "", tokoNama: "",
    ruteId: rute?.id || "", ruteNama: rute?.nama || "",
    wilayahId: wilayah?.id || wilayahId, wilayahNama: wilayah?.nama || "",
  };
}

// → { wilayahId, wilayahNama, ruteId, ruteNama, tokoId, tokoNama, sumber, terlacak }
export function lokasiPiutang(h, idx) {
  const kosong = {
    wilayahId: "", wilayahNama: "", ruteId: "", ruteNama: "", tokoId: "", tokoNama: "",
    sumber: h?.sumberKontrolId ? "kontrol" : "manual", terlacak: false,
  };
  if (!h) return kosong;
  let lok = null;
  if (h.sumberKontrolId) {
    const k = idx.kontrolById.get(h.sumberKontrolId);
    lok = (k && dariToko(idx.tokoById.get(k.tokoId), idx)) || dariTokoByNama(h.pihak, idx);
  } else {
    lok = dariFieldManual(h, idx) || dariTokoByNama(h.pihak, idx);
  }
  if (!lok) return kosong;
  return { ...kosong, ...lok, terlacak: !!(lok.wilayahId || lok.ruteId) };
}

// Lokasi hanya bermakna untuk Piutang Toko/Konsinyasi (piutang karyawan, pinjaman, dst tidak
// terikat wilayah).
export const punyaLokasi = (h) =>
  h?.tipe === "piutang" && h?.kategori === KATEGORI_PIUTANG_TOKO;

// Rekonsiliasi untuk kartu "Sisa Piutang" di Rekap.
//  - rows: baris kontrol yang SAMA dengan yang dipakai ringkasanUangKontrol (sudah kena filter
//    periode/wilayah/rute), supaya "Piutang Timbul" dan "Sisa Piutang" selalu satu cakupan.
//  - Piutang kunjungan ditemukan lewat sumberKontrolId, atau lewat piutangId / rusakPiutangId
//    di baris kontrol.
// Mengembalikan:
//  timbulTercatat : total nominalAwal piutang kunjungan itu yang SUDAH ada di Neraca
//  sisa           : yang masih belum lunas SAAT INI (sama dengan angka di Neraca)
//  terbayar       : timbulTercatat − sisa (dibatasi per piutang)
//  terbayarKontrol: bagian terbayar yang lewat kolom "Tagihan Lama" di Kontrol
//  terbayarLain   : bagian terbayar lewat tombol Tagih di Neraca / edit manual
//  manual         : piutang Toko/Konsinyasi tanpa kunjungan (dibuat manual), sesuai filter wilayah/rute
export function ringkasSisaPiutang({ rows, hutangPiutang, db, filterWilayahId, filterRuteId, idx }) {
  const indeks = idx || bangunIndeksLokasi(db);
  const idKontrol = new Set();
  const idPiutang = new Set();
  (rows || []).forEach((k) => {
    if (k?.id) idKontrol.add(k.id);
    if (k?.piutangId) idPiutang.add(k.piutangId);
    if (k?.rusakPiutangId) idPiutang.add(k.rusakPiutangId);
  });

  const hasil = {
    timbulTercatat: 0, sisa: 0, terbayar: 0, terbayarKontrol: 0, terbayarLain: 0, n: 0, nBelumLunas: 0,
    manual: { n: 0, nBelumLunas: 0, sisa: 0, nTanpaWilayah: 0, nDikecualikanFilter: 0 },
  };

  (hutangPiutang || []).forEach((h) => {
    if (h?.tipe !== "piutang") return;
    const nominal = num(h.nominalAwal);
    const bayar = Math.min(num(h.terbayar), nominal);
    const sisa = Math.max(0, nominal - bayar);

    const dariKunjungan = idPiutang.has(h.id) || (h.sumberKontrolId && idKontrol.has(h.sumberKontrolId));
    if (dariKunjungan) {
      hasil.n++;
      hasil.timbulTercatat += nominal;
      hasil.sisa += sisa;
      hasil.terbayar += bayar;
      const viaKontrol = Math.min(bayar, num(indeks.alokasiKontrol.get(h.id)));
      hasil.terbayarKontrol += viaKontrol;
      hasil.terbayarLain += bayar - viaKontrol;
      if (sisa > 0) hasil.nBelumLunas++;
      return;
    }

    // Piutang manual Toko/Konsinyasi (tanpa kunjungan asal).
    if (h.sumberKontrolId || !punyaLokasi(h)) return;
    const lok = lokasiPiutang(h, indeks);
    if (filterRuteId || filterWilayahId) {
      const cocok = filterRuteId ? lok.ruteId === filterRuteId : lok.wilayahId === filterWilayahId;
      if (!cocok) {
        hasil.manual.nDikecualikanFilter++;
        return;
      }
    }
    hasil.manual.n++;
    hasil.manual.sisa += sisa;
    if (sisa > 0) hasil.manual.nBelumLunas++;
    if (!lok.terlacak) hasil.manual.nTanpaWilayah++;
  });

  return hasil;
}
