# Perbaikan kirim latar belakang & sinkron inkremental

1. Jembatan ke runner menggantung di APK (objek plugin Capacitor dikembalikan dari fungsi async).
   Antrean kini ditulis langsung lewat `@capacitor/preferences` (group = label runner).
2. Entri yang ditolak tidak lagi menahan antrean (mesin runner memberi status -1 untuk semua HTTP >= 400).
3. Runner membaca ulang antrean sebelum tiap kiriman, supaya data lama tidak menimpa data baru.
4. Sinkron inkremental: kursor tidak melewati entri yang masih menunggu dikirim.

## Setelah unggah
- Build ulang APK (ada plugin baru) dan deploy ulang web. `VITE_SINKRON_DELTA` tetap kosong.

## Uji di HP (belum diuji di perangkat)
1. Login, lalu logout: harus kembali ke halaman login.
2. Login, matikan data, input 1 toko & 1 kontrol, tekan Home, usap-tutup aplikasi, nyalakan data.
3. Tunggu 20-30 menit TANPA membuka aplikasi, lalu cek di HP lain.
4. Ulangi untuk edit dan hapus.
Bila gagal: `adb logcat` / aplikasi log, cari "RUNNER WORKER" atau "KOTLIN FETCH ERROR".
Pastikan API key Firebase tidak dibatasi "HTTP referrer" (runner memanggil tanpa referrer).
Paksa Berhenti menghentikan runner sampai aplikasi dibuka lagi.
