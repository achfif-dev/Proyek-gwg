// Produk yang tampil di form Kontrol: dicentang di Master Toko, masih punya stok,
// sudah tercatat di entri yang sedang diedit, atau ditambahkan manual.
export function produkDititip(produkAktif, toko, rec, tambahan = []) {
  if (!toko) return [];
  return produkAktif.filter(({ id }) =>
    tambahan.includes(id) || !!toko[`produk_${id}`] || Number(toko[`stok_${id}`]) > 0 ||
    (!!rec && (!!rec[`ditarik_${id}`] || ["stok", "terjual", "rusak", "bonusInput"].some(x => Number(rec[`${x}_${id}`]) > 0))));
}
