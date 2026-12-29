import { useEffect, useState } from "react";
import { firebaseDB } from "../firebase/init";
import { encodeEmailKey } from "../lib/dataHelpers";
import { baruDiberiRole } from "../lib/statusAkses";

const ditolak = (e) => /permission.denied/i.test(`${e?.code || ""} ${e?.message || ""}`);

// status: "cek"       → belum ada jawaban
//         "penuh"     → boleh membaca daftar pengguna (Admin/Manajer)
//         "terbatas"  → daftar pengguna ditolak server (Sales, Viewer, belum terdaftar, atau Rules salah)
//         "tidak-tahu"→ gangguan jaringan; perilaku lama dipertahankan
// bolehData (hanya saat "terbatas"): true = data kerja terbaca (Sales), false = ditolak, null = tidak tahu.
export function useAksesServer(user, fbReady) {
  const [hasil, setHasil] = useState({ status: "cek", barisSendiri: null, uid: null });

  useEffect(() => {
    if (!user?.email || !fbReady || !firebaseDB) return;
    let batal = false;
    let lepasPantau = null;
    const { db, ref, get, onValue } = firebaseDB;
    const barisRef = () => ref(db, `gwg_data/shared/pengguna/U_${encodeEmailKey(user.email)}`);
    const selesai = (status, barisSendiri = null, bolehData = null) => {
      if (!batal) setHasil({ status, barisSendiri, bolehData, uid: user.uid });
    };
    // Wilayah hanya boleh dibaca Admin/Manajer/Sales.
    const cekData = async () => {
      try { await get(ref(db, "gwg_data/shared/wilayah")); return true; }
      catch (e) { return ditolak(e) ? false : null; }
    };
    (async () => {
      try {
        await get(ref(db, "gwg_data/shared/pengguna"));
        selesai("penuh");
      } catch (e) {
        if (!ditolak(e)) return selesai("tidak-tahu");
        let baris = null;
        try { baris = (await get(barisRef())).val(); } catch { /* baris belum ada / jaringan */ }
        const bolehData = await cekData();
        selesai("terbatas", baris, bolehData);
        if (batal || bolehData !== false) return;
        // Akun belum punya akses: pantau baris sendiri. Listener data sudah ditolak server,
        // jadi begitu Admin memberi role, muat ulang agar semuanya tersambung lagi.
        const roleAwal = baris?.role;
        lepasPantau = onValue(barisRef(), async (snap) => {
          if (!baruDiberiRole(roleAwal, snap.val()?.role)) return;
          if ((await cekData()) === true && !batal) window.location.reload();
        }, () => {});
      }
    })();
    return () => { batal = true; lepasPantau?.(); };
  }, [user, fbReady]);

  // Hasil milik akun sebelumnya tidak boleh dipakai setelah ganti akun.
  return user && hasil.uid === user.uid ? hasil : { status: "cek", barisSendiri: null, bolehData: null };
}
