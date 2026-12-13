// Wilayah tugas pengguna. Satu Sales boleh memegang beberapa wilayah.
//
// Bentuk data di pengguna/{id}:
//   wilayahId  : string — wilayah utama (tetap diisi supaya data & aplikasi versi lama tetap jalan)
//   wilayahIds : { [wilayahId]: true } — hanya ada bila wilayahnya lebih dari satu
// Gabungan keduanya = wilayah yang boleh diakses (sama dengan pengecekan di Firebase Rules v24).

export function wilayahPengguna(pengguna) {
  const ids = new Set();
  if (pengguna?.wilayahId) ids.add(pengguna.wilayahId);
  Object.entries(pengguna?.wilayahIds || {}).forEach(([id, aktif]) => { if (aktif === true) ids.add(id); });
  return [...ids];
}

// Kebalikan wilayahPengguna(): dari daftar pilihan Admin ke field yang disimpan.
export function fieldWilayah(ids) {
  return {
    wilayahId: ids[0] || "",
    wilayahIds: ids.length > 1 ? Object.fromEntries(ids.map(id => [id, true])) : null,
  };
}

export function namaWilayah(ids, daftarWilayah) {
  return ids.map(id => (daftarWilayah || []).find(w => w.id === id)?.nama || id).join(", ");
}
