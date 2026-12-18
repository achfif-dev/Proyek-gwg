import { useState, useEffect } from "react";
import { Icon } from "../theme/icons.jsx";
import { deriveSyncStatus, teksRingkasAntrean } from "../lib/syncStatus";
import { salinLog } from "../lib/diagLog";

const WARNA = {
  ok:   { fg: "rgba(255,255,255,.8)", bg: "transparent" },
  info: { fg: "rgba(255,255,255,.95)", bg: "rgba(255,255,255,.18)" },
  warn: { fg: "#FCD34D", bg: "rgba(252,211,77,.25)" },
  bad:  { fg: "#FCA5A5", bg: "rgba(220,38,38,.35)" },
};

// Satu indikator sinkronisasi untuk seluruh header. Memakai status gabungan
// (lib/syncStatus.js). Di layar kecil label teks disembunyikan (gw-hide-xs),
// tetapi warna latar + ikon berputar + badge angka TETAP tampil, dan ketukan
// menampilkan penjelasan lengkap (tooltip `title` tidak ada di layar sentuh).
// onKirimSekarang: paksa sambung ulang + kirim antrean (dari useDB.kirimSekarang).
// getRingkasAntrean: baca rincian antrean saat diketuk (berapa hasil kontrol belum terkirim).
export function SyncIndicator({ variant = "inline", onDenied, onKirimSekarang, getRingkasAntrean, ...input }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 10000); return () => clearInterval(t); }, []);
  const st = deriveSyncStatus({ ...input, now });
  const c = WARNA[st.level] || WARNA.ok;
  const IconCmp = Icon[st.icon] || Icon.cloud;
  const pill = variant === "pill" || st.level !== "ok";
  async function ketuk(e) {
    e.stopPropagation();
    if (st.key === "ditolak" && onDenied) { onDenied(); return; }
    // Rincian antrean ("2 hasil kontrol, 1 data toko belum terkirim") — hanya bila ada yang tertunda.
    let rinci = "";
    if (getRingkasAntrean && st.count > 0) {
      try { rinci = teksRingkasAntrean(await getRingkasAntrean()); } catch { /* rincian hanya tambahan */ }
    }
    const info = `${st.count > 0 ? st.count + " " : ""}${st.label}\n\n${st.title}${rinci}`;
    // Status bermasalah: salin log diagnosa ke clipboard (untuk ditempel ke chat), tawarkan
    // KIRIM ULANG SEKARANG (tanpa muat ulang) bila ada antrean, lalu muat ulang sebagai opsi terakhir.
    if (["macet", "putus", "error"].includes(st.key)) {
      salinLog(`status=${st.key} antrean=${st.count}`).then(ok => {
        const logTxt = ok ? "Log diagnosa sudah disalin ke clipboard — tempelkan ke chat." : "(Log diagnosa gagal disalin.)";
        if (onKirimSekarang && st.count > 0) {
          if (window.confirm(`${info}\n\n${logTxt}\n\nCoba kirim ulang SEKARANG? Koneksi disambung ulang dan antrean langsung dikirim. Data tetap aman di perangkat.`)) {
            onKirimSekarang();
            return;
          }
        }
        const muat = window.confirm(`${info}\n\n${logTxt}\n\nMuat ulang aplikasi sekarang? Data yang belum terkirim tetap aman dan dikirim setelah dimuat ulang.`);
        if (muat) window.location.reload();
      });
      return;
    }
    alert(info);
  }
  return (
    <span role="status" aria-live="polite" onClick={ketuk} title={st.title}
      style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer", color: c.fg,
        background: pill ? c.bg : "transparent", borderRadius: 99, padding: pill ? "1px 8px" : 0,
        fontSize: 10, fontWeight: st.level === "ok" ? 400 : 700, whiteSpace: "nowrap" }}>
      <span className={st.spin ? "gw-spin" : undefined} style={{ display: "inline-flex" }}>
        <IconCmp size={11} strokeWidth={2.5} />
      </span>
      {st.count > 0 && <span style={{ fontWeight: 800 }}>{st.count}</span>}
      <span className="gw-hide-xs">{st.label}</span>
    </span>
  );
}
