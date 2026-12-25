// Aturan edit Kontrol oleh akun Sales. Harus seiring dengan Firebase Rules (kontrol/$tahun/$id).
export const OLEH_TANPA_PERSETUJUAN = "Otomatis (tanpa persetujuan)";

// Hanya isian form yang dikirim. Field sistem (status, createdAt, piutangId, dst.) ditolak server
// kalau ditulis ulang oleh Sales — walau nilainya tidak berubah.
const ISIAN = ["tanggal", "catatanStatus", "catatan", "nominalDisetor", "keteranganSetoran", "salesPelapor", "tagihanLama", "rusakTanggungan"];
const ISIAN_PRODUK = /^(stok|terjual|bonusInput|rusak|ditarik)_/;

// Mengembalikan alasan penolakan, atau "" bila boleh. `baru` (opsional) = isi form yang akan disimpan.
export function alasanTakBisaEdit(rec, { email, tanpaPersetujuan }, baru) {
  if (!rec) return "Entri ini tidak ditemukan. Muat ulang aplikasi.";
  if (rec.status === "ditolak") return "Entri yang ditolak hanya bisa diubah oleh Admin/Manajer.";
  if (!email || rec.createdBy !== email) return "Kamu hanya bisa mengedit entri yang kamu buat sendiri. Minta Admin/Manajer untuk mengoreksinya.";
  const menunggu = rec.status === "menunggu";
  if (!menunggu && !tanpaPersetujuan) return "Entri yang sudah disetujui hanya bisa diubah oleh Admin/Manajer.";
  if (baru) {
    if (baru.tokoId !== rec.tokoId) return "Toko tidak bisa diganti. Ajukan hapus entri ini lalu input ulang.";
    const n = menunggu ? 4 : 7; // menunggu: tahun sama; sudah berlaku: bulan sama
    if (String(baru.tanggal).slice(0, n) !== String(rec.tanggal).slice(0, n)) {
      return `Tanggal hanya bisa diubah dalam ${menunggu ? "tahun" : "bulan"} yang sama.`;
    }
  }
  return "";
}

export function perubahanSales(rec, payload, { tanpaPersetujuan, tinjau }) {
  const ubah = {};
  // bulanKoreksi WAJIB field pertama: aplikasi mengirim satu field per tulisan sesuai urutan ini,
  // dan Rules menolak field lain pada entri yang sudah berlaku selama bulanKoreksi belum ada di server.
  if (tanpaPersetujuan && !tinjau && rec.status !== "menunggu") ubah.bulanKoreksi = String(rec.tanggal).slice(0, 7);
  Object.keys(payload).forEach(k => {
    if (!ISIAN.includes(k) && !ISIAN_PRODUK.test(k)) return;
    if (payload[k] === undefined || payload[k] === null || payload[k] === rec[k]) return;
    ubah[k] = payload[k];
  });
  if (!tanpaPersetujuan || tinjau) return ubah; // tetap "menunggu"; batas 24 jam tidak diulang. `tinjau`: produk rusak dibayar wajib ditinjau manual
  ubah.tindakLanjut = true; // jurnal & piutang diproses perangkat Admin/Manajer
  if (rec.status === "menunggu") {
    ubah.status = "disetujui";
    ubah.disetujuiOleh = OLEH_TANPA_PERSETUJUAN;
  }
  return ubah;
}
