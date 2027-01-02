// Sinkron inkremental untuk toko & kontrol. Record TIDAK berubah; setiap tulisan juga menandai
// `_ubah/{tabel}/{id}` = waktu server (atomik). Saat dibuka, app hanya mengambil id yang
// penandanya >= kursor. Hapus ikut terbawa: penanda ada, record-nya null.
// Mati secara default. Nyalakan per klien dengan VITE_SINKRON_DELTA=1 SETELAH Rules baru terpasang.

export const DELTA_AKTIF = String(import.meta.env?.VITE_SINKRON_DELTA || "") === "1";
export const MARGIN_MS = 2 * 60 * 1000;
export const PENUH_TIAP_MS = 7 * 24 * 60 * 60 * 1000; // jaring pengaman (edit manual di Console, APK lama)
// Di sinyal lemah, unduh ulang BERKALA (bukan karena epoch) ditunda sampai 30 hari.
export const PENUH_TIAP_MS_LEMAH = 30 * 24 * 60 * 60 * 1000;
export function sinyalLemah(k = globalThis.navigator?.connection) {
  return !!k && (!!k.saveData || /2g|3g/.test(k.effectiveType || "") || (k.downlink > 0 && k.downlink < 1.5));
}
export const WAKTU_SERVER = { ".sv": "timestamp" };

export function tandaUntuk(path, aktif = DELTA_AKTIF) {
  if (!aktif) return null;
  const p = String(path || "").split("/");
  if (p[0] === "toko" && p[1]) return `_ubah/toko/${p[1]}`;
  if (p[0] === "lokasiKunjungan" && p[1]) return `_ubah/lokasiKunjungan/${p[1]}`;
  if (p[0] === "kontrol" && p[1] && p[2]) return `_ubah/kontrol_${p[1]}/${p[2]}`;
  return null;
}

export const perluPenuh = ({ state, epoch, jumlahLokal, sekarang, lemah = sinyalLemah() }) =>
  !state || state.v !== 2 || state.epoch !== epoch || !jumlahLokal || sekarang - state.penuhAt > (lemah ? PENUH_TIAP_MS_LEMAH : PENUH_TIAP_MS);

// Terapkan hasil ke array. `ubah` = { id: record | null }.
// Alasan unduh penuh (untuk penanda sinkron). Urutannya sama dengan perluPenuh.
export const alasanPenuh = ({ state, epoch, jumlahLokal }) =>
  !state ? "belum ada catatan sinkron" : state.v !== 2 ? "versi catatan lama" : state.epoch !== epoch ? "epoch berubah"
    : !jumlahLokal ? "salinan HP kosong" : "lebih dari 7 hari";

export function terapkanUbah(arr, ubah) {
  const map = new Map((arr || []).map((r) => [String(r.id), r]));
  for (const [id, rec] of Object.entries(ubah)) { if (rec == null) map.delete(id); else map.set(id, rec); }
  return [...map.values()];
}

// fb: { ref, onValue, onChildAdded, onChildChanged, query, orderByValue, startAt, db }
// terapkan({ penuh, data }) → Promise, selesai setelah salinan lokal tersimpan.
export function pasangDelta({ fb, base, path, tanda, epoch, simpanan, jumlahLokal, terlindung, terapkan, siap, tuntas = () => {}, pulih = () => {}, galat, lapor = () => {}, sekarang = () => Date.now() }) {
  const awal = Date.now();
  const lama = () => `${Math.round((Date.now() - awal) / 1000)} dtk`;
  let cara = "";
  let mati = false;
  const lepas = [];
  const sekali = (r) => new Promise((ok, gagal) => fb.onValue(r, (s) => ok(s.val()), gagal, { onlyOnce: true }));
  const acu = (p) => fb.ref(fb.db, `${base}/${p}`);

  const ikuti = async (state) => {
    if (mati) return;
    const q = fb.query(acu(`_ubah/${tanda}`), fb.orderByValue(), fb.startAt(state.kursor));
    const sudah = new Map(); // id → penanda yang sudah diambil
    // id → penanda yang DILEWATI karena edit lokalnya masih di antrean. Kursor tidak boleh melewatinya,
    // dan penanda lokal (perkiraan jam HP saat offline) tidak boleh ikut memajukan kursor: kalau tidak,
    // perubahan HP lain yang belum diterima akan terlewat setelah aplikasi dibuka ulang.
    const tertahan = new Map();
    const ambil = async (entri) => {
      if (!entri.length) return;
      const hasil = await Promise.all(entri.map(async ([id]) => [id, await sekali(acu(`${path}/${id}`))]));
      const lindung = await terlindung(); // edit lokal yang belum terkirim tidak boleh ditimpa
      if (mati) return;
      await terapkan({ penuh: false, data: Object.fromEntries(hasil.filter(([id]) => !lindung.has(id))) });
      let maju = state.kursor;
      for (const [id, t] of entri) {
        sudah.set(id, t); // penanda sama tidak diambil ulang; kiriman kita sendiri mengubah nilainya
        if (lindung.has(id)) { tertahan.set(id, t); continue; }
        tertahan.delete(id);
        maju = Math.max(maju, t - MARGIN_MS);
      }
      for (const t of tertahan.values()) maju = Math.min(maju, t - 1);
      state = { ...state, kursor: Math.max(state.kursor, maju) };
      await simpanan.tulis(state);
      pulih(); // pengambilan berhasil → galat sementara tabel ini hilang
    };
    // Susulan pertama diambil utuh, supaya kita tahu kapan "sinkron" benar-benar selesai.
    const susulan = Object.entries((await sekali(q)) || {}).map(([id, t]) => [id, Number(t) || 0]);
    await ambil(susulan);
    if (mati) return;
    lapor(`${cara || "susulan"}, ${susulan.length} perubahan, ${lama()}`);
    tuntas();
    let antre = new Map(), tunda = null, jalan = Promise.resolve();
    const terima = (s) => {
      const t = Number(s.val()) || 0;
      if (sudah.get(s.key) === t) return;
      antre.set(s.key, t);
      clearTimeout(tunda);
      tunda = setTimeout(() => {
        const entri = [...antre]; antre = new Map();
        jalan = jalan.then(() => ambil(entri)).catch(galat); // kursor tidak maju → diulang saat dibuka lagi
      }, 300);
    };
    lepas.push(fb.onChildAdded(q, terima, galat), fb.onChildChanged(q, terima, galat), () => clearTimeout(tunda));
  };

  (async () => {
    const state = await simpanan.baca();
    const geser = Number(await sekali(fb.ref(fb.db, ".info/serverTimeOffset"))) || 0;
    if (mati) return;
    const jumlah = jumlahLokal();
    if (jumlah) siap(); // salinan lokal langsung bisa dipakai
    const mulai = sekarang() + geser; // jam SERVER: jam HP bisa meleset
    if (!perluPenuh({ state, epoch, jumlahLokal: jumlah, sekarang: mulai })) return ikuti(state);
    cara = `UNDUH PENUH (${alasanPenuh({ state, epoch, jumlahLokal: jumlah })})`;
    lapor(`${cara}, berjalan`);
    const data = (await sekali(acu(path))) || {}; // utuh atau tidak sama sekali
    cara += ` ${Object.keys(data).length} record, terunduh ${lama()}`;
    if (mati) return;
    await terapkan({ penuh: true, data, lindung: await terlindung() });
    const baru = { v: 2, epoch, kursor: mulai - MARGIN_MS, penuhAt: mulai };
    await simpanan.tulis(baru);
    siap(); await ikuti(baru);
  })().catch(galat);

  return () => { mati = true; lepas.forEach((f) => typeof f === "function" && f()); };
}
