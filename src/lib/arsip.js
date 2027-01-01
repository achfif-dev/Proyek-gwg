// Logika arsip tahunan "kontrol" & "jurnalUmum" ke Google Drive.
// Semua ketergantungan (Firebase, Drive) disuntikkan supaya bisa dites.
import { BASE, jalankanJobs, bacaKunci, bukaKunci, pasangKunci } from "./backupRestore";

const INDEKS = { kontrol: ["kontrolYearsIndex", "kontrolArchiveIndex"], jurnalUmum: ["jurnalYearsIndex", "jurnalArchiveIndex"] };

// Bandingkan isi tanpa peduli urutan kunci.
const urut = (v) => Array.isArray(v) ? v.map(urut)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, urut(v[k])])) : v;
export const samaIsi = (a, b) => JSON.stringify(urut(a)) === JSON.stringify(urut(b));

// null = boleh diarsipkan; selain itu berisi alasan penolakan.
// records dipakai untuk tahu bulan mana yang punya data jurnal.
export function alasanTidakBolehArsip(jenis, year, { now = new Date(), tutupBuku = [], mulaiAkuntansi = "", records = [] } = {}) {
  const y = Number(year), ini = now.getFullYear();
  if (!(y < ini)) return `Tahun ${year} masih berjalan.`;
  const tertutup = new Set(tutupBuku.map(t => t.id));
  const wajib = new Set();
  if (jenis === "jurnalUmum") {
    records.forEach(r => { const b = String(r?.bulanKey || r?.tanggal || "").slice(0, 7); if (b.startsWith(`${year}-`)) wajib.add(b); });
  }
  if (y === ini - 1) {
    if (now.getMonth() < 3) return `Tahun ${year} masih dipakai untuk rekap akhir tahun (bisa diarsipkan mulai April).`;
    if (mulaiAkuntansi) {
      for (let m = 1; m <= 12; m++) {
        const b = `${year}-${String(m).padStart(2, "0")}`;
        if (b >= mulaiAkuntansi.slice(0, 7)) wajib.add(b);
      }
    }
  }
  const belum = [...wajib].filter(b => !tertutup.has(b)).sort();
  return belum.length ? `Belum Tutup Buku: ${belum.join(", ")}.` : null;
}

const baca = async (fb, p) => (await fb.get(fb.ref(fb.rtdb, `${BASE}/${p}`))).val();

export const jurnalTahunTerarsip = async (fb, year) => !!(await baca(fb, `jurnalArchiveIndex/${year}`));

// Unggah → unduh ulang & cocokkan → baca ulang server → baru hapus.
export async function jalankanArsip(fb, drive, { jenis, year, namaFile, deskripsi, buatMeta, cekBoleh }) {
  const [idxTahun, idxArsip] = INDEKS[jenis];
  const data = await baca(fb, `${jenis}/${year}`);
  if (!data || !Object.keys(data).length) return { ok: false, message: `Tidak ada data tahun ${year} untuk diarsipkan.` };
  const alasan = cekBoleh?.(Object.values(data));
  if (alasan) return { ok: false, message: alasan };
  // Dibaca dari server: daftar arsip di perangkat ini bisa basi.
  if ((await baca(fb, `${idxArsip}/${year}`))?.fileId) {
    return { ok: false, message: `Tahun ${year} sudah punya file arsip. Pulihkan dulu dari arsip, baru arsipkan ulang.` };
  }

  const archivedAt = new Date().toISOString();
  const recordCount = Object.keys(data).length;
  const file = await drive.unggah(namaFile, { jenis, year, archivedAt, recordCount, data }, deskripsi);
  if (!file?.id) return { ok: false, message: "Upload gagal (tidak dapat file ID). Data di database tidak diubah." };
  const batal = async (message) => {
    try { await drive.hapus(file.id); } catch { /* file sisa di Drive tidak berbahaya */ }
    return { ok: false, message };
  };
  let unduhan;
  try { unduhan = await drive.unduh(file.id); }
  catch (e) { return batal(`File arsip tidak bisa dibaca ulang (${e.message}). Data di database tidak diubah.`); }
  if (!samaIsi(unduhan?.data, data)) return batal("Isi file di Drive tidak sama dengan database. Data di database tidak diubah.");
  if (!samaIsi(await baca(fb, `${jenis}/${year}`), data)) {
    return batal("Ada data yang berubah selama proses arsip. Dibatalkan supaya tidak ada yang hilang; ulangi saat tidak ada yang sedang input.");
  }
  const lama = await baca(fb, `${idxArsip}/${year}`);
  await fb.update(fb.ref(fb.rtdb, BASE), {
    [`${jenis}/${year}`]: null,
    [`${idxTahun}/${year}`]: null,
    [`${idxArsip}/${year}`]: {
      fileId: file.id,
      driveLink: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
      archivedAt, recordCount,
      ...(buatMeta ? buatMeta(data, lama) : {}),
    },
  });
  return { ok: true, recordCount };
}

// Tulis kembali isi file arsip. Record yang sudah ada di server TIDAK ditimpa.
// Catatan arsip baru dihapus setelah semua record berhasil ditulis.
export async function jalankanPulihkanArsip(fb, drive, { jenis, year }) {
  const [idxTahun, idxArsip] = INDEKS[jenis];
  const entri = await baca(fb, `${idxArsip}/${year}`);
  if (!entri?.fileId) return { ok: false, message: "File arsip tahun ini tidak tercatat." };
  const file = await drive.unduh(entri.fileId);
  if (String(file?.year) !== String(year) || !file?.data) return { ok: false, message: "Isi file arsip tidak sesuai. Tidak ada yang diubah." };

  const server = (await baca(fb, `${jenis}/${year}`)) || {};
  const jobs = Object.entries(file.data).filter(([id]) => !(id in server)).map(([id, rec]) => ({
    path: `${jenis}/${year}/${id}`,
    // Rules mewajibkan bulanKey pada jurnal baru; entri lama belum tentu punya.
    value: jenis === "jurnalUmum" && !rec.bulanKey ? { ...rec, bulanKey: String(rec.tanggal).slice(0, 7) } : rec,
  }));

  // Jurnal di bulan terkunci tidak bisa ditulis: buka kuncinya sementara (hanya Admin).
  let kunci = [], gagal = [];
  if (jenis === "jurnalUmum" && jobs.length) {
    kunci = (await bacaKunci(fb)).filter(([id]) => String(id).startsWith(`${year}-`));
  }
  try {
    if (kunci.length) {
      const g = await bukaKunci(fb, kunci);
      if (g.length) return { ok: false, message: `Gagal membuka kunci Tutup Buku (${g[0].pesan}). Hanya Admin yang bisa memulihkan jurnal.` };
    }
    gagal = await jalankanJobs(fb, jobs);
  } finally {
    if (kunci.length) {
      const g = await pasangKunci(fb, kunci);
      if (g.length) gagal.push(...g);
    }
  }
  if (gagal.length) return { ok: false, message: `${gagal.length} data gagal dipulihkan (${gagal[0].pesan}). Catatan arsip dipertahankan, silakan ulangi.` };
  await fb.update(fb.ref(fb.rtdb, BASE), { [`${idxTahun}/${year}`]: true, [`${idxArsip}/${year}`]: null });
  return { ok: true, message: `${jobs.length} data tahun ${year} dipulihkan ke database aktif.` };
}
