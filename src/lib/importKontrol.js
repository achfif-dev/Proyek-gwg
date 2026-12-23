// Logika murni Import Kontrol Bulanan (dipisah dari TabKontrol.jsx supaya bisa dites).
import { recalcTokoStok } from "./dataHelpers.js";

const p2 = (n) => String(n).padStart(2, "0");
const norm = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

// Terima teks YYYY-MM-DD, angka serial Excel (sel bertipe tanggal), atau Date.
// Hasil: "YYYY-MM-DD", atau "" kalau tidak valid.
export function tanggalImport(raw) {
  let s = "";
  if (raw instanceof Date) {
    if (!Number.isNaN(raw.getTime())) s = `${raw.getFullYear()}-${p2(raw.getMonth() + 1)}-${p2(raw.getDate())}`;
  } else if (typeof raw === "number") {
    // 36526 = 2000-01-01, 73415 = 2101-01-01; di luar itu dianggap salah ketik.
    if (raw >= 36526 && raw < 73415) s = new Date((Math.floor(raw) - 25569) * 86400000).toISOString().slice(0, 10);
  } else {
    s = String(raw ?? "").trim().slice(0, 10);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : ""; // tolak 2026-02-30
}

// Nama toko boleh kembar → wajib dibedakan lewat Kode Toko, jangan menebak.
export function cariTokoImport(tokoList, nama, kode) {
  let cocok = (tokoList || []).filter((t) => norm(t.nama) === norm(nama));
  if (!cocok.length) return { alasan: "tidak-ada" };
  if (norm(kode)) {
    cocok = cocok.filter((t) => norm(t.kode) === norm(kode));
    if (!cocok.length) return { alasan: "kode-salah" };
  }
  return cocok.length === 1 ? { toko: cocok[0] } : { alasan: "ganda", jumlah: cocok.length };
}

// Sama seperti input manual Admin: berlaku ("disetujui"). `tindakLanjut` membuat efek di
// TabKontrol memposting jurnal (menghormati saklar akuntansi & tanggal mulainya) satu per satu.
export function entriImport(payload, { id, createdBy, waktu = Date.now() }) {
  return { ...payload, id, status: "disetujui", tindakLanjut: true, createdAt: waktu, ...(createdBy ? { createdBy } : {}) };
}

// Stok & ceklis produk HANYA untuk toko yang ada di file import; hitungannya
// sama dengan input manual (ikut Penyesuaian Stok, abaikan menunggu/ditolak).
export function sinkronTokoSetelahImport({ db, produkAktif, kontrol, tokoIds }) {
  const ids = new Set(tokoIds);
  return (db.toko || []).map((t) => {
    if (!ids.has(t.id)) return t;
    let updated = t;
    recalcTokoStok(db, produkAktif, t.id, (_tabel, _id, u) => { updated = { ...updated, ...u }; }, kontrol, db.penyesuaian || []);
    const terakhir = kontrol
      .filter((k) => k.tokoId === t.id && k.status !== "menunggu" && k.status !== "ditolak")
      .sort((a, b) => (a.tanggal || "").localeCompare(b.tanggal || "") || (a.id || "").localeCompare(b.id || ""))
      .pop();
    if (!terakhir) return updated;
    const adaSekarang = produkAktif.filter((p) => !!t[`produk_${p.id}`]).map((p) => p.id);
    const tambah = produkAktif.filter((p) => Number(terakhir[`stok_${p.id}`] || 0) > 0 && !adaSekarang.includes(p.id)).map((p) => p.id);
    if (!tambah.length) return updated;
    const akhir = [...adaSekarang, ...tambah];
    const flags = Object.fromEntries(produkAktif.map((p) => [`produk_${p.id}`, akhir.includes(p.id)]));
    return { ...updated, ...flags, produkIds: akhir };
  });
}
