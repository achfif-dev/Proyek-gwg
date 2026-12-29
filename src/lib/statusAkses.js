// Aturan status akses akun (dipakai useAksesServer dan BannerAkses).
// Sales memang TIDAK boleh membaca seluruh daftar pengguna (lihat Rules), jadi penolakan
// daftar itu saja bukan tanda "belum diberi akses". Penentunya: data kerja bisa dibaca atau tidak.
export const roleKerja = (role) => ["Admin", "Manajer", "Sales"].includes(role);

// Role berubah menjadi role kerja sejak pertama dicek (mis. Viewer dijadikan Sales).
export const baruDiberiRole = (roleAwal, roleKini) => roleKini !== roleAwal && roleKerja(roleKini);

export function perluBannerAkses(akses, isSuperAdmin) {
  if (akses.status !== "terbatas") return false;
  // Super Admin harus bisa membaca daftar pengguna; ditolak berarti Rules belum cocok.
  return !!isSuperAdmin || akses.bolehData === false;
}
