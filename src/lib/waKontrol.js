// Kirim hasil Kontrol (teks + foto) ke WhatsApp. Tidak menulis apa pun ke database.
import * as foto from "./fotoKunjungan.js";

// Hanya entri yang sudah berlaku. Entri lama tanpa field `status` dianggap disetujui.
export const bolehKirimWa = (rec) => !!rec && (!rec.status || rec.status === "disetujui");

// Nama toko dibersihkan sebelum diapit *...*: tanda format WhatsApp bawaan nama, karakter tak terlihat,
// dan spasi berlebih membuat huruf tebal gagal.
export const namaWa = (v) => String(v ?? "").replace(/[*~`\u200B-\u200F\u2060\uFEFF]/g, "")
  .replace(/\s+/g, " ").replace(/^[\s_]+|[\s_]+$/g, "");

const rupiah = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");

// `row` = baris kontrol yang sudah diperkaya (tokoNama, ruteNama, wilayahNama, totalRev, toko).
export function teksWaKontrol(row, produk, { statusLabel = "Terjual", judul = "", t = (s) => s } = {}) {
  const baris = [`*${t("HASIL KONTROL")}*${judul ? " — " + judul : ""}`,
    `${t("Toko")}: *${namaWa(row.tokoNama)}*${row.toko?.kode ? ` (${row.toko.kode})` : ""}`,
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
  const antre = (await foto.daftarAntreanFoto()).filter(x => x.jenis !== "toko" && x.refId === rec.id);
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

// Kirim massal: satu rekap teks dari daftar yang sedang difilter. Dipecah per blok supaya tiap
// bagian muat di WhatsApp (teks lewat share / wa.me terpotong di sekitar 4096 byte).
export function teksWaMassal(rows, luar, produk, { keterangan = "", statusLabel = () => "Terjual", t = (s) => s, maks = 3000 } = {}) {
  const item = (r) => produk.map(p => {
    const jual = Number(r[`terjual_${p.id}`]) || 0, bonus = Number(r[`bonusInput_${p.id}`]) || 0, rusak = Number(r[`rusak_${p.id}`]) || 0;
    if (!jual && !rusak) return "";
    return `${p.nama || p.id} ${jual}` + (bonus && jual ? ` (+${bonus})` : "") + (rusak ? `, rusak ${rusak}` : "");
  }).filter(Boolean).join("; ");
  let rev = 0, setor = 0;
  const blok = rows.map((r, i) => {
    rev += Number(r.totalRev) || 0; setor += Number(r.nominalDisetor) || 0;
    const isi = item(r), belum = r.nominalDisetor === "" || r.nominalDisetor == null;
    // Nama berakhiran angka ("Roll 24") gagal tebal bila diikuti "— tanggal"; tanggal dipindah ke baris sendiri.
    return [`${i + 1}. *${namaWa(r.tokoNama)}* (${statusLabel(r)})`, r.tanggal, `${r.wilayahNama || "-"} / ${r.ruteNama || "-"}`,
      isi, `${t("Revenue")}: ${rupiah(r.totalRev)} | Setoran: ${belum ? "belum diisi" : rupiah(r.nominalDisetor)}`,
      r.catatan ? `Catatan: ${r.catatan}` : ""].filter(Boolean).join("\n");
  });
  luar.forEach((r, i) => {
    rev += Number(r.totalRev) || 0; setor += Number(r.totalRev) || 0; // luar rute dianggap diterima penuh
    blok.push([`L${i + 1}. *${t("PENJUALAN LUAR RUTE")}* — ${r.tanggal}`, `${r.wilayahNama || "-"}${r.ruteNama ? " / " + r.ruteNama : ""}`,
      item(r), `${t("Revenue")}: ${rupiah(r.totalRev)}`, r.keterangan ? `Keterangan: ${r.keterangan}` : ""].filter(Boolean).join("\n"));
  });
  if (!blok.length) return [];
  blok.unshift([`*REKAP ${t("HASIL KONTROL")}*`, keterangan,
    `${rows.length} kontrol, ${luar.length} luar rute`, `Total ${t("Revenue")}: ${rupiah(rev)}`, `Total setoran: ${rupiah(setor)}`].filter(Boolean).join("\n"));
  const bagian = [""];
  for (const b of blok) {
    const n = bagian.length - 1;
    if (!bagian[n]) bagian[n] = b;
    else if (bagian[n].length + b.length + 2 <= maks) bagian[n] += "\n\n" + b;
    else bagian.push(b);
  }
  return bagian.length > 1 ? bagian.map((x, i) => `(${i + 1}/${bagian.length})\n${x}`) : bagian;
}
