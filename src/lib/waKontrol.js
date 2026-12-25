// Kirim hasil Kontrol (teks + foto) ke WhatsApp. Tidak menulis apa pun ke database.
import * as foto from "./fotoKunjungan.js";

// Hanya entri yang sudah berlaku. Entri lama tanpa field `status` dianggap disetujui.
export const bolehKirimWa = (rec) => !!rec && (!rec.status || rec.status === "disetujui");

const rupiah = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");

// `row` = baris kontrol yang sudah diperkaya (tokoNama, ruteNama, wilayahNama, totalRev, toko).
export function teksWaKontrol(row, produk, { statusLabel = "Terjual", judul = "", t = (s) => s } = {}) {
  const baris = [`*${t("HASIL KONTROL")}*${judul ? " — " + judul : ""}`,
    `${t("Toko")}: *${row.tokoNama}*${row.toko?.kode ? ` (${row.toko.kode})` : ""}`,
    `${t("Wilayah")} / Rute: ${row.wilayahNama} / ${row.ruteNama}`,
    `Tanggal: ${row.tanggal}`];
  if (row.salesPelapor) baris.push(`${t("Sales")}: ${row.salesPelapor}`);
  baris.push(`Status: ${statusLabel}`, "");
  for (const p of produk) {
    const angka = (k) => Number(row[`${k}_${p.id}`]) || 0;
    const [stok, jual, bonus, rusak] = ["stok", "terjual", "bonusInput", "rusak"].map(angka);
    const ditarik = !!row[`ditarik_${p.id}`];
    if (!stok && !jual && !rusak && !ditarik) continue;
    baris.push(`• ${p.nama || p.id}: stok ${stok}, terjual ${jual}`
      + (bonus && jual ? `, bonus ${bonus}` : "") + (rusak ? `, rusak ${rusak}` : "") + (ditarik ? ", DITARIK" : ""));
  }
  baris.push("", `${t("Revenue")}: ${rupiah(row.totalRev)}`);
  const setor = row.nominalDisetor;
  baris.push(`Setoran: ${setor === "" || setor == null ? "belum diisi" : rupiah(setor)}`);
  if (row.keteranganSetoran) baris.push(`Ket. setoran: ${row.keteranganSetoran}`);
  if (Number(row.tagihanLama) > 0) baris.push(`Tagihan lama diterima: ${rupiah(row.tagihanLama)}`);
  if (row.catatan) baris.push(`Catatan: ${row.catatan}`);
  return baris.join("\n");
}

// Penjualan Luar Rute: tanpa toko, tanpa persetujuan, tanpa foto. Revenue dihitung dari harga produk.
export function teksWaLuar(rec, produk, { wilayahNama = "", ruteNama = "", t = (s) => s } = {}) {
  const baris = [`*${t("PENJUALAN LUAR RUTE")}*`, `Tanggal: ${rec.tanggal}`,
    `${t("Wilayah")}${ruteNama ? " / Rute" : ""}: ${wilayahNama || "-"}${ruteNama ? " / " + ruteNama : ""}`];
  if (rec.dicatatOleh) baris.push(`${t("Sales")}: ${rec.dicatatOleh}`);
  baris.push("");
  let total = 0;
  for (const p of produk) {
    const jual = Number(rec[`terjual_${p.id}`]) || 0, bonus = Number(rec[`bonusInput_${p.id}`]) || 0;
    if (!jual && !bonus) continue;
    total += jual * (p.harga || 0);
    baris.push(`• ${p.nama || p.id}: terjual ${jual}` + (bonus ? `, bonus ${bonus}` : ""));
  }
  baris.push("", `${t("Revenue")}: ${rupiah(total)}`);
  if (rec.keterangan) baris.push(`Keterangan: ${rec.keterangan}`);
  return baris.join("\n");
}

async function unduhFoto(url) {
  while (url) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.blob();
    } catch { return null; } // offline
    url = foto.urlCadangan?.(url); // foto lama bisa berada di folder lain
  }
  return null;
}

// Ambil foto tiap slot: antrean lokal (belum terkirim) didahulukan, selain itu dari Cloudinary.
export async function kumpulkanFotoKontrol(rec, tersimpan = {}) {
  const antre = (await foto.daftarAntreanFoto()).filter(x => x.jenis === "kontrol" && x.refId === rec.id);
  const hasil = [], gagal = [];
  for (const s of foto.SLOT_FOTO) {
    const lokal = antre.find(x => x.slot === s.key)?.blob;
    const token = rec[foto.fieldFoto(s.key)];
    // `tersimpan` menjaga foto tetap ada saat item antrean sudah terkirim tapi token belum sampai.
    const blob = lokal || tersimpan[s.key] || (token ? await unduhFoto(foto.urlPenuh(rec.id, s.key, token)) : null);
    if (blob) { tersimpan[s.key] = blob; hasil.push({ slot: s.key, label: s.label, blob }); }
    else if (token) gagal.push(s.label);
  }
  return { hasil, gagal };
}
