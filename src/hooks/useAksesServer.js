import { useEffect, useState } from "react";
import { firebaseDB } from "../firebase/init";
import { encodeEmailKey } from "../lib/dataHelpers";

const ditolak = (e) => /permission.denied/i.test(`${e?.code || ""} ${e?.message || ""}`);

// status: "cek"       → belum ada jawaban
//         "penuh"     → boleh membaca daftar pengguna (Admin/Manajer/Sales)
//         "terbatas"  → ditolak server (Viewer, belum terdaftar, atau Rules salah)
//         "tidak-tahu"→ gangguan jaringan; perilaku lama dipertahankan
export function useAksesServer(user, fbReady) {
  const [hasil, setHasil] = useState({ status: "cek", barisSendiri: null, uid: null });

  useEffect(() => {
    if (!user?.email || !fbReady || !firebaseDB) return;
    let batal = false;
    const { db, ref, get } = firebaseDB;
    const selesai = (status, barisSendiri = null) => { if (!batal) setHasil({ status, barisSendiri, uid: user.uid }); };
    (async () => {
      try {
        await get(ref(db, "gwg_data/shared/pengguna"));
        selesai("penuh");
      } catch (e) {
        if (!ditolak(e)) return selesai("tidak-tahu");
        try {
          const snap = await get(ref(db, `gwg_data/shared/pengguna/U_${encodeEmailKey(user.email)}`));
          selesai("terbatas", snap.val());
        } catch {
          selesai("terbatas");
        }
      }
    })();
    return () => { batal = true; };
  }, [user, fbReady]);

  // Hasil milik akun sebelumnya tidak boleh dipakai setelah ganti akun.
  return user && hasil.uid === user.uid ? hasil : { status: "cek", barisSendiri: null };
}
