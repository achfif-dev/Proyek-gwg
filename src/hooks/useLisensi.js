import { useEffect, useState } from "react";
import { firebaseDB } from "../firebase/init";
import { hitungLisensi } from "../lib/lisensi";

const CACHE_KEY = "gwg_lisensi_cache";
const bacaCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); } catch { return null; } };
const simpanCache = (v) => { try { if (v == null) localStorage.removeItem(CACHE_KEY); else localStorage.setItem(CACHE_KEY, JSON.stringify(v)); } catch {} };

// Membaca gwg_data/_license secara real-time. Hanya untuk TAMPILAN (banner + mode baca-saja
// di UI); penegak sebenarnya adalah Firebase Rules. Cache lokal supaya perangkat yang dibuka
// tanpa sinyal tetap tahu keadaan terakhir. Gagal baca = dianggap tidak diketahui (tidak memblokir UI).
export function useLisensi(user, fbReady) {
  const [data, setData] = useState(() => bacaCache());
  const [sekarang, setSekarang] = useState(() => Date.now());

  useEffect(() => {
    if (!user?.email || !fbReady || !firebaseDB) return;
    const { db, ref, onValue } = firebaseDB;
    let unsub = () => {};
    try {
      unsub = onValue(
        ref(db, "gwg_data/_license"),
        (snap) => { const v = snap.val(); setData(v); simpanCache(v); },
        () => {}
      );
    } catch {}
    return () => { try { unsub(); } catch {} };
  }, [user, fbReady]);

  // Hitung ulang tiap menit supaya status berubah sendiri saat batas waktu lewat.
  useEffect(() => {
    const t = setInterval(() => setSekarang(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  return { data, ...hitungLisensi(data, sekarang) };
}
