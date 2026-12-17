# Saklar persetujuan per Sales

Tab **Pengguna** → edit Sales → centang **"Wajib persetujuan Admin/Manajer"** (default: aktif).
Hanya Admin yang bisa mengubahnya.

| | Aktif (default) | Nonaktif |
|---|---|---|
| Kontrol Bulanan, Penyesuaian/Koreksi Stok, Tarik Toko | menunggu (otomatis disetujui 24 jam) | langsung berlaku |
| Hapus catatan Kontrol lama | perlu persetujuan | tetap perlu persetujuan |

- Pengajuan yang sudah berstatus menunggu tidak ikut disetujui saat saklar dimatikan.
- Jurnal, piutang setoran, dan tagihan lama dari entri langsung diproses saat Admin/Manajer
  membuka aplikasi (tab Kontrol), karena Sales tidak punya izin menulisnya.
- Edit oleh Sales: entri yang masih menunggu (miliknya) selalu bisa dikoreksi. Entri yang sudah
  berlaku hanya bisa dikoreksi Sales yang persetujuannya nonaktif: milik sendiri, toko tetap,
  tanggal dalam bulan yang sama, dan bulan belum Tutup Buku (ditolak server).
- Data: `pengguna/{id}/langsungDisetujui` (boolean).

## Wajib: publikasikan Firebase Rules baru SEBELUM aplikasi baru dipakai
Salin isi `firebase-rules/database_rules_v27_koreksi_sales.json` ke Firebase Console → Realtime Database → Rules → Publish.
