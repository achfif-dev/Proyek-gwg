// Logika lisensi langganan (fungsi murni, tanpa React/Firebase supaya bisa dites).
//
// Data di Firebase: consiq_data/_license  (hanya Super Admin yang boleh menulis)
//   status       "aktif" | "nonaktif"   (label; penegak sebenarnya adalah `batas`)
//   aktifSampai  ms epoch  akhir masa langganan (tampilan + peringatan)
//   tenggangHari 0..90     masa tenggang setelah aktifSampai
//   batas        ms epoch  SETELAH waktu ini Rules menolak semua tulis data bisnis
//                (= aktifSampai + tenggang; "nonaktif" = 1 → langsung ditolak).
//                Tidak ada `batas` = tanpa batas waktu. Tidak ada node = belum diatur.
//   pesan        teks bebas untuk banner (mis. kontak WhatsApp untuk perpanjangan)
//
// Rules hanya membaca `batas` dan `now` milik server, jadi jam HP tidak bisa menipunya.

export const HARI_MS = 86400000;
export const TENGGANG_BAWAAN = 7;
export const PERINGATAN_HARI = 7;

const angka = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function akhirHari(ts) {
  const d = new Date(ts);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

const dua = (n) => String(n).padStart(2, "0");
export const tanggalKeInput = (ts) => {
  if (angka(ts) == null) return "";
  const d = new Date(ts);
  return `${d.getFullYear()}-${dua(d.getMonth() + 1)}-${dua(d.getDate())}`;
};
export const inputKeAkhirHari = (str) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ""));
  if (!m) return null;
  return akhirHari(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime());
};

// Menentukan keadaan lisensi untuk tampilan. `terblokir` HARUS sama dengan keputusan Rules
// (batas ada dan now >= batas), supaya UI baca-saja tepat saat server mulai menolak.
export function hitungLisensi(data, now = Date.now()) {
  if (!data || typeof data !== "object") {
    return { kode: "tidak-diatur", terblokir: false, peringatan: false, sisaHari: null, sisaTenggangHari: null, aktifSampai: null, batas: null, pesan: "" };
  }
  const aktifSampai = angka(data.aktifSampai);
  const batas = angka(data.batas);
  const pesan = typeof data.pesan === "string" ? data.pesan : "";
  const dasar = { aktifSampai, batas, pesan, sisaHari: null, sisaTenggangHari: null };

  if (batas != null && now >= batas) {
    return { ...dasar, kode: data.status === "nonaktif" ? "nonaktif" : "berakhir", terblokir: true, peringatan: true };
  }
  if (aktifSampai != null && now > aktifSampai) {
    return { ...dasar, kode: "tenggang", terblokir: false, peringatan: true, sisaTenggangHari: batas != null ? Math.max(1, Math.ceil((batas - now) / HARI_MS)) : null };
  }
  if (aktifSampai != null && aktifSampai - now <= PERINGATAN_HARI * HARI_MS) {
    return { ...dasar, kode: "segera", terblokir: false, peringatan: true, sisaHari: Math.max(0, Math.ceil((aktifSampai - now) / HARI_MS)) };
  }
  return { ...dasar, kode: "aktif", terblokir: false, peringatan: false, sisaHari: aktifSampai != null ? Math.ceil((aktifSampai - now) / HARI_MS) : null };
}

// Menyusun objek yang ditulis ke consiq_data/_license (ditulis UTUH dengan set()).
export function susunLisensi({ status, aktifSampai, tenggangHari, pesan }, now = Date.now()) {
  const tg = Math.min(90, Math.max(0, Math.round(Number(tenggangHari ?? TENGGANG_BAWAAN)) || 0));
  const aktif = status !== "nonaktif";
  const out = { status: aktif ? "aktif" : "nonaktif", tenggangHari: tg, diubah: now };
  const sampai = angka(aktifSampai);
  if (sampai != null) out.aktifSampai = sampai;
  if (!aktif) out.batas = 1; // sudah lewat → Rules menolak tulis sekarang juga
  else if (sampai != null) out.batas = sampai + tg * HARI_MS;
  const teks = String(pesan || "").trim().slice(0, 300);
  if (teks) out.pesan = teks;
  return out;
}

// Perpanjangan dihitung dari yang lebih akhir: hari ini atau akhir langganan lama.
// Klien yang bayar lebih awal tidak rugi hari; klien yang telat tidak dapat hari gratis.
export function perpanjangSampai(aktifSampaiLama, hari, now = Date.now()) {
  const dasar = Math.max(now, angka(aktifSampaiLama) ?? 0);
  return akhirHari(dasar + hari * HARI_MS);
}
