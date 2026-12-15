// ─────────────────────────────────────────────────────────────────────────
// HPP RAHASIA — Harga Modal/HPP produk TIDAK lagi disimpan di `produk/{id}`
// (yang bisa dibaca Sales), melainkan di path terpisah `produkHpp/{id}` = angka,
// yang hanya bisa dibaca & ditulis Admin/Manajer (lihat Firebase Rules v25).
//
// Di sisi aplikasi, Admin/Manajer tetap melihat `produk[i].hargaModal` seperti
// biasa — nilainya digabung dari `db.produkHpp` hanya di lapisan keluaran
// useDB (gabungkanHppKeProduk). Semua tab/helper yang membaca `hargaModal`
// tidak perlu diubah. Di sisi Sales, `produkHpp` tidak pernah dimuat, jadi
// `hargaModal` memang tidak ada di perangkatnya.
//
// Modul ini murni (tanpa Firebase/React) supaya bisa dites.
// ─────────────────────────────────────────────────────────────────────────

const kosong = (v) => v === undefined || v === null || v === "";

/** Salin record produk TANPA field hargaModal. */
export function polosProduk(rec) {
  if (!rec || typeof rec !== "object" || !("hargaModal" in rec)) return rec;
  const { hargaModal, ...rest } = rec; // eslint-disable-line no-unused-vars
  return rest;
}

/** Pecah 1 record produk → { record (tanpa hargaModal), hpp (angka | undefined) }. */
export function pisahRecordProduk(rec) {
  if (!rec || typeof rec !== "object" || !("hargaModal" in rec)) return { record: rec, hpp: undefined };
  const { hargaModal, ...record } = rec;
  return { record, hpp: kosong(hargaModal) ? undefined : (Number(hargaModal) || 0) };
}

function samaDangkal(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(k => a[k] === b[k] || JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/**
 * Dipakai save(): newDB boleh membawa produk[i].hargaModal (mis. dari objek `db`
 * yang sudah digabung). Hasilnya: state "bersih" (produk tanpa hargaModal,
 * produkHpp ikut diperbarui) + `hppUpd` = path produkHpp/* yang harus ditulis.
 * Record yang isinya tidak berubah dikembalikan sebagai referensi LAMA supaya
 * diff per-record di save() tidak menulis ulang semuanya.
 */
export function bersihkanProdukHpp(prevDB, newDB) {
  const hppUpd = {};
  if (!newDB || !Array.isArray(newDB.produk)) return { dbBersih: newDB, hppUpd };
  const adaHargaModal = newDB.produk.some(p => p && typeof p === "object" && "hargaModal" in p);
  const lamaHpp = prevDB?.produkHpp || {};
  const prevById = new Map((prevDB?.produk || []).map(p => [p.id, p]));

  // Produk yang dihapus lewat save() → hapus HPP-nya juga (hanya bila HPP-nya memang kita pegang).
  const hppBaru = { ...(newDB.produkHpp || lamaHpp) };
  let hppBerubah = newDB.produkHpp !== undefined && newDB.produkHpp !== prevDB?.produkHpp;
  if (newDB.produk !== prevDB?.produk) {
    const idBaru = new Set(newDB.produk.map(p => p?.id));
    prevById.forEach((_, id) => {
      if (!idBaru.has(id) && hppBaru[id] !== undefined) { delete hppBaru[id]; hppUpd[`produkHpp/${id}`] = null; hppBerubah = true; }
    });
  }
  if (!adaHargaModal && !hppBerubah) return { dbBersih: newDB, hppUpd };

  const produkBaru = newDB.produk.map(p => {
    if (!p || typeof p !== "object" || !("hargaModal" in p)) return p;
    const { record, hpp } = pisahRecordProduk(p);
    if (hpp !== undefined && hppBaru[p.id] !== hpp) { hppBaru[p.id] = hpp; hppUpd[`produkHpp/${p.id}`] = hpp; hppBerubah = true; }
    const lama = prevById.get(p.id);
    return lama && samaDangkal(lama, record) ? lama : record;
  });
  return {
    dbBersih: { ...newDB, produk: produkBaru, ...(hppBerubah ? { produkHpp: hppBaru } : {}) },
    hppUpd,
  };
}

/** Gabungkan produkHpp ke produk[i].hargaModal (hanya untuk keluaran ke UI Admin/Manajer). */
export function gabungkanHppKeProduk(produk, produkHpp) {
  const arr = Array.isArray(produk) ? produk : [];
  if (!produkHpp || Object.keys(produkHpp).length === 0) return produk;
  return arr.map(p => (p && produkHpp[p.id] !== undefined ? { ...p, hargaModal: produkHpp[p.id] } : p));
}

/**
 * Migrasi satu kali: data lama menyimpan hargaModal di dalam produk/{id}.
 * Kembalikan multi-path update (atomik) yang memindahkannya ke produkHpp/{id}
 * lalu menghapus field-nya dari produk/{id}. Nilai produkHpp yang SUDAH ada
 * tidak ditimpa.
 */
export function bangunMigrasiHpp(produkServer, hppServer) {
  const daftar = Array.isArray(produkServer) ? produkServer : Object.values(produkServer || {});
  const hpp = hppServer || {};
  const upd = {};
  daftar.forEach(p => {
    if (!p || !p.id || !("hargaModal" in p)) return;
    if (hpp[p.id] === undefined && !kosong(p.hargaModal)) upd[`produkHpp/${p.id}`] = Number(p.hargaModal) || 0;
    upd[`produk/${p.id}/hargaModal`] = null;
  });
  return upd;
}

/** Untuk Restore: pecah snapshot (format lama atau baru) → produk bersih + peta HPP gabungan. */
export function pisahHppSnapshot(snapshot) {
  const produk = Array.isArray(snapshot?.produk) ? snapshot.produk
    : (snapshot?.produk && typeof snapshot.produk === "object" ? Object.values(snapshot.produk) : []);
  const hpp = { ...(snapshot?.produkHpp || {}) };
  const produkBersih = produk.map(p => {
    const { record, hpp: h } = pisahRecordProduk(p);
    if (h !== undefined && hpp[p.id] === undefined) hpp[p.id] = h; // format lama: hargaModal ada di dalam produk
    return record;
  });
  return { produkBersih, hpp };
}
