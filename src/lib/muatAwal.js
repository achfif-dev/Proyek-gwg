// Muat awal yang tahan sinyal lemah — fungsi murni (mudah dites), dipakai useDB.js.
//
// Masalah yang diatasi: daftar toko/kontrol selama ini dibangun HANYA dari data yang sudah tiba dari server.
// Di sinyal lemah, hasil parsial (atau kosong) menimpa state dan salinan lokal (IndexedDB), sehingga toko
// "hilang" dan Sales tak bisa memilih toko saat input kontrol.
//
// Pendekatan: peta data diisi dulu dari salinan lokal ("seed"), lalu ditimpa/dilengkapi data server begitu tiba.
// Item seed yang tak pernah dikonfirmasi server baru DIPANGKAS (dibuang) bila koneksi sudah stabil dan aliran
// data tenang cukup lama — dan tidak pernah bila item itu masih menunggu di antrean kirim.

// Isi `peta` dari `daftarLokal` untuk id yang belum ada. Id seed dicatat di `seed` (Set).
export function seedPeta(peta, seed, daftarLokal) {
  let n = 0;
  for (const rec of daftarLokal || []) {
    if (!rec || rec.id == null) continue;
    const id = String(rec.id);
    if (peta[id] !== undefined) continue;
    peta[id] = rec; seed.add(id); n++;
  }
  return n;
}

// Buang item seed yang tak dikonfirmasi server, kecuali id di `terlindung`. Mengembalikan jumlah dibuang.
export function pangkasPeta(peta, seed, terlindung = new Set()) {
  let n = 0;
  for (const id of [...seed]) {
    if (terlindung.has(id)) continue;
    delete peta[id]; seed.delete(id); n++;
  }
  return n;
}

// Kapan aman memangkas: terhubung stabil, aliran data diam cukup lama, dan server sudah mengirim
// sebagian besar dari yang ada di salinan lokal (kalau tidak, kemungkinan unduhan belum selesai).
export function bolehPangkas({ terhubung, lamaTerhubungMs = 0, diamMs = 0, jumlahServer = 0, seedAwal = 0,
  stabilMs = 45000, diamMinMs = 20000, ambang = 0.8 }) {
  if (!terhubung || !(seedAwal > 0)) return false;
  if (lamaTerhubungMs < stabilMs || diamMs < diamMinMs) return false;
  return jumlahServer >= seedAwal * ambang;
}

// Id yang masih menunggu di antrean kirim (tidak boleh dipangkas). Path antrean:
// toko → `toko/{id}[/field]`; kontrol → `kontrol/{tahun}/{id}[/field]`.
export function idTerlindung(entries, tabel, tahun) {
  const s = new Set();
  for (const e of entries || []) {
    const p = String((e && e.path) || "").split("/");
    if (p[0] !== tabel) continue;
    if (tabel === "kontrol") { if (tahun != null && p[1] !== String(tahun)) continue; if (p[2]) s.add(p[2]); }
    else if (p[1]) s.add(p[1]);
  }
  return s;
}

// Rasio `bolehPangkas` menahan selamanya bila datanya sedikit (hapus 1 dari 2 toko = 50% < 80%).
// Untuk seed yang sedikit, tanyakan server satu per satu: yang benar-benar null dibuang.
export async function pangkasTerkonfirmasi(peta, seed, terlindung, ambil, maks = 50) {
  const ids = [...seed].filter((id) => !terlindung.has(id));
  if (!ids.length || ids.length > maks) return 0;
  let n = 0;
  for (const id of ids) {
    let ada;
    try { ada = await ambil(id); } catch { continue; } // tak bisa memastikan → pertahankan
    if (!seed.has(id)) continue; // keburu dikirim server
    if (ada == null) { delete peta[id]; seed.delete(id); n++; }
  }
  return n;
}
