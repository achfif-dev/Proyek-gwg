# Wajib foto kunjungan sales

Saklar baru di Tab Pengguna (di bawah "Wajib tag lokasi"): **Wajib foto setiap kunjungan sales**.
Disimpan di `pengaturan/foto {wajib}`. Pengecualian per sales: checkbox **Bebaskan dari wajib foto kunjungan**
di Edit pengguna (`pengguna.bebasFoto`, hanya Admin yang bisa menyetel true).

Perilaku (Sales saja, saklar menyala, tidak dibebaskan):
- Tambah Kontrol: tombol Simpan ditolak sampai minimal 1 dari 3 slot foto (toko/produk/etalase) terisi.
  Dicek SEBELUM mengambil GPS. Label "Foto Kunjungan" berubah merah + "(wajib, minimal 1 foto)".
- Edit Kontrol tidak diwajibkan. Penjualan Luar Rute tidak punya input foto, jadi tidak diwajibkan.
- Jika Cloudinary belum dikonfigurasi (`fotoAktif()` false) aturan otomatis tidak berlaku, supaya Sales tidak terkunci.

BATAS PENTING: ini pemeriksaan di aplikasi saja. Tidak seperti tag lokasi, Firebase Rules tidak bisa memastikan foto ada,
karena foto diunggah belakangan lewat antrean offline dan token-nya baru ditulis ke record setelah upload.
Sales yang memakai versi lama/klien termodifikasi masih bisa menyimpan tanpa foto, dan foto yang gagal diunggah
tetap membuat kontrol tersimpan (alert lama "sebagian foto gagal disiapkan").

WAJIB publikasikan Firebase Rules baru SEBELUM fitur dipakai (tanpa ini menyimpan pengguna dengan `bebasFoto`
ditolak karena rules pengguna menolak field tak dikenal):
- GWG: firebase-rules/database_rules_v33_wajib_foto.json (turunan v32)
- ConsiQ: firebase-rules/database.rules.template.json dan database.rules.achfif.json

File: src/lib/wajibFoto.js (baru), src/App.jsx, src/features/kontrol/TabKontrol.jsx,
src/features/pengguna/TabPengguna.jsx, src/components/FotoKunjungan.jsx, tests/wajib-foto.test.mjs.
