// Tag lokasi kunjungan sales. Pengaturan: pengaturan/lokasi {wajib, diaktifkanAt} (diubah Admin di tab Pengguna),
// pengecualian per sales: pengguna.bebasLokasi. Data GPS: lokasiKunjungan/{idKunjungan} (hanya dibaca Admin/Manajer).
export const pengaturanLokasi = (db) => (db?.pengaturan || []).find(p => p.id === "lokasi") || null;

export const wajibLokasi = (db, pengguna) =>
  pengguna?.role === "Sales" && !pengguna.bebasLokasi && !!pengaturanLokasi(db)?.wajib;

const PESAN = {
  1: "Izin lokasi ditolak. Aktifkan izin Lokasi untuk aplikasi/situs ini, lalu simpan lagi.",
  2: "Lokasi tidak tersedia. Pastikan GPS menyala, lalu coba di tempat yang lebih terbuka.",
  3: "GPS terlalu lama merespons. Coba di tempat yang lebih terbuka, lalu simpan lagi.",
};

export function ambilLokasi(geo = globalThis.navigator?.geolocation) {
  return new Promise((resolve, reject) => {
    if (!geo) return reject(new Error("Perangkat ini tidak mendukung lokasi."));
    geo.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, akurasi: Math.round(coords.accuracy), at: Date.now() }),
      (e) => reject(new Error(PESAN[e?.code] || "Gagal mengambil lokasi.")),
      { enableHighAccuracy: true, timeout: 30000, maximumAge: 60000 },
    );
  });
}

export const urlPeta = (l) => `https://www.google.com/maps?q=${l.lat},${l.lng}`;
