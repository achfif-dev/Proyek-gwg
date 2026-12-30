// Ringkasan antrean yang belum terkirim. "lama" = entri tertua sudah lewat 24 jam.
const SEHARI = 24 * 3600 * 1000;
export function ringkasTertahan(data = [], foto = [], now = Date.now()) {
  const waktu = [...data, ...foto].map(e => e.ts).filter(Number.isFinite);
  const umur = waktu.length ? now - Math.min(...waktu) : 0;
  return { data: data.length, foto: foto.length, total: data.length + foto.length, hari: Math.floor(umur / SEHARI), lama: umur >= SEHARI };
}
