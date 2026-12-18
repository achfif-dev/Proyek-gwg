# Kirim antrean saat aplikasi TERTUTUP (APK)

## Cara kerja
1. Aplikasi masuk background → antrean tulis (IndexedDB) + refresh token login disalin ke runner native
   (`public/runners/sync-runner.js`, plugin `@capacitor/background-runner` 2.0.0 — versi untuk Capacitor 6).
2. Android menjalankan runner tiap ±15 menit (minimum dari Android) walau aplikasi ditutup. Runner
   memperbarui ID token lalu mengirim tiap entri lewat REST Firebase (PUT, urut `ts`: toko sebelum kontrol).
3. Aplikasi dibuka lagi → `ambilHasil` mengembalikan daftar path+versi yang sudah terkirim → entri yang
   sama dihapus dari antrean lokal. Jika catatan itu tak sampai, aplikasi mengirim ulang (idempoten).
4. Logout → runner menghapus antrean + kredensial.
Web/PWA tidak terpengaruh (semua pembungkus no-op di luar APK).

## Wajib setelah mengekstrak
- `npm install` (atau `npm ci`) — `package.json` dan `package-lock.json` sudah diperbarui.
- `npx cap sync android` — menyalin runner ke aset APK. CI (`npx cap sync android`) sudah melakukannya.
- Android: agar tidak dimatikan sistem, minta pengguna (Sales) mematikan optimasi baterai untuk aplikasi
  (Pengaturan → Aplikasi → ConsiQ → Baterai → Tanpa batasan). Beberapa merek (Xiaomi, Oppo, Vivo, Huawei)
  sangat agresif; lihat https://dontkillmyapp.com.

## Batasan yang perlu diketahui
- Tidak berjalan setelah **Paksa Berhenti** (Force stop) dari pengaturan Android; usap-tutup dari daftar
  aplikasi biasanya masih berjalan, tapi tergantung merek HP.
- Interval ≥15 menit dan tidak presisi; bukan pengiriman instan.
- Refresh token disimpan di penyimpanan privat aplikasi (SharedPreferences; `allowBackup=false`),
  tidak dienkripsi. Dihapus saat logout.
- Entri yang ditolak rules (403) tidak dikirim runner; ditandai & ditampilkan aplikasi saat dibuka.
- Belum diuji di perangkat nyata (lihat catatan di balasan).
