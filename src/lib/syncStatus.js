// Status sinkronisasi TUNGGAL untuk ikon header. Fungsi murni (mudah dites).
// Urutan prioritas = dari yang paling perlu diketahui pengguna:
//   ditolak server > offline perangkat > putus dari server Firebase > gagal baca
//   > antrean macet > mengirim > memuat awal > memuat latar belakang > OK
// Penting: "OK" hanya ditampilkan bila Firebase BENAR-BENAR terhubung
// (fbConnected === true) — bukan sekadar perangkat punya jaringan.

export const SYNC_STUCK_MS = 45000; // antrean tertunda tanpa kemajuan selama ini = "macet"

const jam = (ms) => (ms ? new Date(ms).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : null);

// Kendala pengiriman terakhir (kode + pesan) untuk ditampilkan saat ikon diketuk —
// supaya penyebab "macet" bisa dibaca langsung dari layar HP.
export function teksKendala(err) {
  if (!err) return "";
  const kode = err.code ? `[${err.code}] ` : "";
  return `\n\nKendala terakhir: ${kode}${err.message || "tidak diketahui"}`;
}

// Kunci pengiriman antrean dengan pengambilalihan: kalau pengiriman sebelumnya
// menggantung lebih lama dari `staleMs` (mis. satu `await` tak pernah selesai),
// pemanggil baru BOLEH mengambil alih — kalau tidak, semua flush berikutnya
// langsung keluar dan antrean macet sampai aplikasi di-refresh.
// Nama tabel yang belum selesai, supaya sumber "Sinkronisasi..." yang lama kelihatan.
const teksMenunggu = (m, r) => (m?.length ? `\n\nMenunggu: ${m.join(", ")}` : "") + (r?.length ? `\n\nCara muat:\n${r.join("\n")}` : "");

export function keputusanFlush({ berjalan, mulai, now, staleMs = 90000 }) {
  if (!berjalan) return "mulai";
  return now - mulai > staleMs ? "ambil-alih" : "tunda";
}

export function deriveSyncStatus({
  isOnline = true, fbConnected = null, writeDeniedCount = 0, syncError = null,
  pendingSync = 0, sendProgressAt = null, now = Date.now(),
  syncing = false, dataStillSyncing = false, menunggu = [], rincian = [], lastSendOk = null, lastSync = null, sendError = null,
} = {}) {
  const lastSyncMs = lastSync instanceof Date ? lastSync.getTime() : (lastSync || null);

  if (writeDeniedCount > 0) {
    return { key: "ditolak", level: "bad", icon: "ban", spin: false, count: writeDeniedCount,
      label: "ditolak",
      title: `${writeDeniedCount} perubahan DITOLAK server (tidak ada izin) — belum tersimpan di server. Ketuk untuk melihat rinciannya.` };
  }
  if (!isOnline) {
    return { key: "offline", level: "warn", icon: "wifiOff", spin: false, count: pendingSync,
      label: pendingSync > 0 ? "Offline · menunggu" : "Offline · data lokal",
      title: "Perangkat tidak punya koneksi internet — perubahan tersimpan di perangkat ini dan akan terkirim otomatis begitu online kembali." };
  }
  if (fbConnected === false) {
    return { key: "putus", level: "warn", icon: "wifiOff", spin: false, count: pendingSync,
      label: pendingSync > 0 ? "Tak terhubung · menunggu" : "Tak terhubung ke server",
      title: "Perangkat online, tetapi belum tersambung ke server data (sinyal lemah / jaringan tanpa internet). Perubahan tetap aman tersimpan di perangkat dan akan terkirim otomatis saat tersambung. Aplikasi mencoba menyambung ulang sendiri sekitar tiap 30 detik; Firebase sendiri bisa menunda percobaan sampai beberapa menit di sinyal lemah, jadi ini dipercepat." };
  }
  if (syncError) {
    return { key: "error", level: "bad", icon: "warning", spin: false, count: 0,
      label: "Gagal sync", title: String(syncError) };
  }
  if (pendingSync > 0) {
    const macet = sendProgressAt != null && now - sendProgressAt > SYNC_STUCK_MS;
    if (macet) {
      const detik = Math.round((now - sendProgressAt) / 1000);
      return { key: "macet", level: "warn", icon: "warning", spin: false, count: pendingSync,
        label: "tertunda · macet",
        title: `${pendingSync} perubahan belum terkirim dan belum ada kemajuan selama ${detik} detik. Sistem terus mencoba (kirim ulang tiap 10 detik, sambung ulang koneksi maks tiap 30 detik); data aman di perangkat. Jika berlanjut, periksa sinyal atau muat ulang aplikasi.${teksKendala(sendError)}` };
    }
    return { key: "mengirim", level: "info", icon: "refresh", spin: true, count: pendingSync,
      label: "Mengirim perubahan...",
      title: "Sedang mengirim perubahan yang tersimpan di perangkat ke server." };
  }
  if (syncing) {
    return { key: "memuat", level: "info", icon: "refresh", spin: true, count: 0,
      label: "Sinkronisasi...", title: "Sedang memuat data dari cloud — di jaringan lambat ini bisa makan waktu." + teksMenunggu(menunggu, rincian) };
  }
  if (dataStillSyncing) {
    return { key: "memuat-latar", level: "info", icon: "refresh", spin: true, count: 0,
      label: "Memuat data...", title: "Data masih mengalir di latar belakang — angka di Dashboard/Kontrol bisa masih bertambah." + teksMenunggu(menunggu, rincian) };
  }
  const terima = jam(lastSyncMs), kirim = jam(lastSendOk);
  const terbaru = jam(Math.max(lastSyncMs || 0, lastSendOk || 0) || null);
  return { key: "ok", level: "ok", icon: "cloud", spin: false, count: 0,
    label: terbaru ? `Sinkron ${terbaru}` : "Terhubung",
    title: `Terhubung ke server.${terima ? ` Data terakhir diterima ${terima}.` : ""}${kirim ? ` Perubahan terakhir terkirim ${kirim}.` : ""}` + teksMenunggu([], rincian) };
}

// Pelindung MUAT AWAL: kapan hasil dari server boleh MENIMPA salinan lokal (toko/kontrol).
// Latar belakang: listener per-child tidak punya sinyal "selesai"; aplikasi menganggap muat
// awal selesai bila aliran data diam 0,9 dtk atau 12 dtk tanpa data. Saat sinyal hilang/sangat
// lambat, itu salah dikira "server kosong/hanya sedikit" lalu salinan lokal (dan IndexedDB)
// ikut tertimpa. Keputusan:
//  • "tahan"  → jangan timpa; pakai salinan lokal dulu, coba lagi nanti
//  • "terima" → timpa dengan data server (perilaku lama)
// Tak terhubung → selalu "tahan". Terhubung tetapi hasil kosong/menyusut tajam dibanding lokal
// → "tahan" sampai koneksi stabil `stabilMs` (data benar-benar sedikit/kosong di server).
export function keputusanMuatAwal({ terhubung, jumlahBaru, jumlahLokal, lamaTerhubungMs = 0, ambang = 0.8, stabilMs = 45000 }) {
  if (!terhubung) return "tahan";
  // Salinan lokal kosong (HP baru / data dihapus / login pertama): hasil 0 BUKAN bukti server kosong di sinyal
  // lemah — tahan sampai koneksi stabil `stabilMs`. Begitu ada data yang tiba, terima (tak ada yang bisa hilang).
  if (!(jumlahLokal > 0)) return jumlahBaru > 0 || lamaTerhubungMs >= stabilMs ? "terima" : "tahan";
  const menyusut = jumlahBaru === 0 || jumlahBaru < jumlahLokal * ambang;
  return menyusut && lamaTerhubungMs < stabilMs ? "tahan" : "terima";
}

// ─────────────────────────────────────────────────────────────────────────────
//  JARINGAN LEMAH / TANPA SINYAL — kebijakan kirim ulang (fungsi murni, mudah dites)
// ─────────────────────────────────────────────────────────────────────────────

// Parameter jendela kirim menurut jumlah kegagalan BERUNTUN. Di sinyal lemah, mengirim
// 20 tulisan sekaligus membuat semuanya berebut bandwidth sempit dan SEMUANYA kena timeout
// (tak ada satu pun yang sempat di-ACK → antrean tidak pernah berkurang). Setelah gagal,
// jendela diperkecil dan batas waktu diperpanjang, sampai 1 tulisan per putaran dengan
// waktu longgar — satu per satu pasti lebih mungkin lolos daripada rombongan. Urutan kirim
// (ts) tetap dijaga drainQueue, jadi toko tetap terkirim sebelum kontrolnya.
// Begitu ada yang berhasil, penghitung direset ke 0 dan jendela kembali normal.
export function parameterKirim(gagalBeruntun = 0) {
  const n = Math.max(0, Math.floor(Number(gagalBeruntun) || 0));
  if (n === 0) return { concurrency: 20, timeoutMs: 25000 };
  // Setelah putus-sambung, SDK sinkron ulang semua listener di socket yang SAMA dan tulisan mengantre di
  // belakangnya (log lapangan: ±50 dtk). Batas < itu hanya memicu putus-sambung lagi → lingkaran.
  if (n === 1) return { concurrency: 8, timeoutMs: 60000 };
  if (n === 2) return { concurrency: 3, timeoutMs: 90000 };
  return { concurrency: 1, timeoutMs: 120000 };
}

// Jeda MINIMUM antar upaya putus-sambung paksa koneksi Firebase, menurut lama terputus.
// SDK Firebase sendiri menaikkan jeda sambung sampai 5 menit; kita mereset jedanya.
// Awal-awal dirapatkan (sinyal naik-turun biasanya pulih cepat), lalu direnggangkan
// supaya HP yang berjam-jam tanpa sinyal tidak boros baterai.
export function jedaSambungMs(lamaTerputusMs = 0) {
  if (lamaTerputusMs < 120000) return 15000;   // 2 menit pertama: tiap 15 dtk
  if (lamaTerputusMs < 600000) return 30000;   // sampai 10 menit: tiap 30 dtk
  return 60000;                                // lebih lama: tiap 60 dtk
}

// Ringkasan isi antrean kirim untuk ditampilkan ke pengguna ("3 hasil kontrol belum terkirim").
// `entries` = isi antrean IndexedDB ({ path, ... }). Path kontrol: `kontrol/{tahun}/{id}`;
// toko: `toko/{id}`. Entri yang sudah ditandai `denied` tidak dihitung (punya banner sendiri).
export function ringkasAntrean(entries) {
  const r = { total: 0, kontrol: 0, toko: 0, lainnya: 0 };
  (entries || []).forEach((e) => {
    if (!e || e.denied) return;
    const p = String(e.path || "");
    r.total++;
    if (p.startsWith("kontrol/")) r.kontrol++;
    else if (p.startsWith("toko/")) r.toko++;
    else r.lainnya++;
  });
  return r;
}

// Teks rincian antrean untuk dialog indikator. Kosong bila tak ada yang tertunda.
export function teksRingkasAntrean(r) {
  if (!r || !(r.total > 0)) return "";
  const bagian = [];
  if (r.kontrol > 0) bagian.push(`${r.kontrol} hasil kontrol`);
  if (r.toko > 0) bagian.push(`${r.toko} data toko`);
  if (r.lainnya > 0) bagian.push(`${r.lainnya} data lain`);
  return `\n\nBelum terkirim: ${bagian.join(", ")} (aman tersimpan di perangkat).`;
}

// Koneksi Firebase yang BARU tersambung masih sinkron ulang; memutusnya lagi hanya mengulang unduhan
// dari nol ("badai sambung-ulang"). Selama umurnya di bawah ini, putus-sambung paksa ditunda.
export const UMUR_SAMBUNGAN_MIN_MS = 90000;

// Jeda minimum antar putus-sambung paksa menurut jumlah putaran macet beruntun: 30 → 60 → 120 → 240 dtk.
export function jedaPutusSambungMs(gagalBeruntun = 0) {
  const n = Math.max(0, Math.floor(Number(gagalBeruntun) || 0));
  return [30000, 30000, 60000, 120000, 240000][Math.min(n, 4)];
}
