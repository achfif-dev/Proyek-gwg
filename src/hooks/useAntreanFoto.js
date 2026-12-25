import { useEffect, useRef } from "react";
import { fotoAktif, prosesAntreanFoto, langgananAntreanFoto } from "../lib/fotoKunjungan";

// Menjalankan antrean upload foto kunjungan di LEVEL APP (bukan di dalam TabKontrol),
// supaya foto tetap terkirim walau Sales sudah pindah tab / menutup modal.
// Pemicu: mount, event "online", item baru masuk antrean, dan jaring pengaman tiap 30 dtk.
export function useAntreanFoto({ db, updateRecord, aktif }) {
  const dbRef = useRef(db);
  dbRef.current = db;
  const updRef = useRef(updateRecord);
  updRef.current = updateRecord;

  useEffect(() => {
    if (!aktif || !fotoAktif()) return undefined;
    const jalan = () => prosesAntreanFoto({
      kontrol: {
        ada: (id) => (dbRef.current.kontrol || []).some(k => k.id === id),
        tulis: (id, field, token) => updRef.current("kontrol", id, { [field]: token }),
      },
      luar: {
        ada: (id) => (dbRef.current.penjualanLuar || []).some(p => p.id === id),
        tulis: (id, field, token) => updRef.current("penjualanLuar", id, { [field]: token }),
      },
      toko: {
        ada: (id) => (dbRef.current.toko || []).some(t => t.id === id),
        tulis: (id, field, token) => updRef.current("toko", id, { [field]: token }),
      },
    }).catch(() => { /* gagal = tetap di antrean, dicoba lagi */ });
    jalan();
    const t = setInterval(jalan, 30000);
    window.addEventListener("online", jalan);
    // Layar kembali aktif (buka lagi dari background): coba kirim foto yang tertunda tanpa menunggu 30 dtk.
    const saatTampil = () => { if (document.visibilityState === "visible") jalan(); };
    document.addEventListener("visibilitychange", saatTampil);
    const lepas = langgananAntreanFoto(jalan);
    return () => { clearInterval(t); window.removeEventListener("online", jalan); document.removeEventListener("visibilitychange", saatTampil); lepas(); };
  }, [aktif]);
}
