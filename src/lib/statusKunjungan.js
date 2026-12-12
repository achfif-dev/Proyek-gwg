// Aturan status kunjungan (catatanStatus) terhadap penjualan.
//
// "Toko Tutup" dan "Tidak Terjual" berarti TIDAK ADA produk terjual pada kunjungan itu.
// Kalau ternyata ada produk terjual (mis. toko A tutup saat didatangi pagi, lalu dikunjungi lagi
// di hari yang sama saat pulang dan ternyata buka & laku, dan hasil kontrol yang lama DIEDIT),
// status itu otomatis menjadi "" (Terjual normal). Status "Bermasalah" dan "Isi Manual" tidak
// disentuh: keduanya boleh menyertai kunjungan yang ada penjualannya.
const STATUS_HARUS_TANPA_PENJUALAN = new Set(["tutup", "terjual"]);

export function statusSetelahPenjualan(catatanStatus, adaTerjual) {
  const st = catatanStatus || "";
  return adaTerjual && STATUS_HARUS_TANPA_PENJUALAN.has(st) ? "" : st;
}
