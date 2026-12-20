// Wajib foto kunjungan sales. Pengaturan: pengaturan/foto {wajib} (diubah Admin di tab Pengguna),
// pengecualian per sales: pengguna.bebasFoto.
// CATATAN: ini pemeriksaan di sisi aplikasi saja (tidak ada rules server seperti tag lokasi). Foto diunggah
// belakangan lewat antrean (tahan offline) dan token-nya baru ditulis ke record kontrol setelah upload,
// jadi Firebase Rules tidak bisa memeriksa "foto sudah ada" saat kontrol disimpan.
import { SLOT_KEYS, fotoAktif } from "./fotoKunjungan.js";

export const pengaturanFoto = (db) => (db?.pengaturan || []).find(p => p.id === "foto") || null;

// `aktif` = Cloudinary terkonfigurasi. Tanpa itu input foto tidak tampil, jadi mewajibkannya akan
// mengunci Sales dari menyimpan kontrol sama sekali.
export const wajibFoto = (db, pengguna, aktif = fotoAktif()) =>
  !!aktif && pengguna?.role === "Sales" && !pengguna.bebasFoto && !!pengaturanFoto(db)?.wajib;

// draft = { toko: File, produk: File, etalase: File } — minimal satu slot terisi.
export const adaFotoDraft = (draft) => SLOT_KEYS.some(k => !!draft?.[k]);
