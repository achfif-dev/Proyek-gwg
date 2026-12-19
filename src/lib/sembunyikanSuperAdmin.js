// Menyembunyikan akun Super Admin (pemilik/vendor) dari tampilan pengguna klien.
// Hanya TAMPILAN: baris tetap ada di database (Rules, guard hapus/edit, dan hitungan "Admin terakhir"
// tetap memakai data lengkap). Super Admin sendiri tetap melihat semuanya.
export function tampilkanDaftar(daftar, viewerIsSuperAdmin, isSuperAdminEmail) {
  const arr = daftar || [];
  if (viewerIsSuperAdmin) return arr;
  return arr.filter((p) => !isSuperAdminEmail(p?.email));
}
