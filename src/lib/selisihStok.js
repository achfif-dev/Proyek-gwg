// Membandingkan stok yang tercatat di toko dengan stok hasil hitung dari riwayat
// Kontrol + Penyesuaian (rumus yang sama dengan aplikasi: recalcTokoStok).
// Hanya MEMBACA. Selisih berarti stok diubah tanpa catatan, atau data belum sinkron.
import { recalcTokoStok } from "./dataHelpers";

export function periksaSelisihStok(db, produkAktif, tahunTidakTerlihat) {
  const kontrol = {}, penyesuaian = {};
  (db.kontrol || []).forEach(k => (kontrol[k.tokoId] ||= []).push(k));
  (db.penyesuaian || []).forEach(p => (penyesuaian[p.tokoId] ||= []).push(p));
  const selisih = [], dilewati = [], tanpaRiwayat = [];
  (db.toko || []).forEach(toko => {
    let seharusnya = null;
    const hasil = recalcTokoStok({ toko: [toko] }, produkAktif, toko.id, (_t, _id, u) => { seharusnya = u; },
      kontrol[toko.id] || [], penyesuaian[toko.id] || [], false, { senyap: true, tahunTidakTerlihat });
    if (hasil?.dilewati) { dilewati.push(toko); return; }
    if (!seharusnya) {
      if ((produkAktif || []).some(p => Number(toko[`stok_${p.id}`] || 0) > 0)) tanpaRiwayat.push(toko);
      return;
    }
    const beda = (produkAktif || [])
      .map(p => ({ produk: p.nama || p.id, tercatat: Number(toko[`stok_${p.id}`] || 0), seharusnya: seharusnya[`stok_${p.id}`] }))
      .filter(x => x.tercatat !== x.seharusnya);
    if (beda.length) selisih.push({ toko, beda });
  });
  return { selisih, dilewati, tanpaRiwayat };
}
