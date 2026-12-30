import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { firebaseDB, firebaseAuth } from "../firebase/init";
import { FIREBASE_CONFIGURED, FIREBASE_CONFIG } from "../firebase/config";
import { idbGet, idbSet, queueWriteMany, queueGetAll, queueRemoveManyIfSame, queueGetDenied, queueCount, queueRetryDenied, queueDiscardDenied, drainQueue, isPermissionDenied, isKirimTimeout, saveLocalDB, flushLocalDBNow } from "../lib/offlineStore";
import { catatGalat, hapusGalat, pilihGalat } from "../lib/galatBaca";
import { DB_EMPTY } from "../config/dbEmpty";
import { loadAppConfig } from "../config/appConfig";
import { keputusanFlush, parameterKirim, jedaSambungMs, jedaPutusSambungMs, UMUR_SAMBUNGAN_MIN_MS, ringkasAntrean } from "../lib/syncStatus";
import { kirimEntriRest } from "../lib/kirimRest";
import { Network } from "@capacitor/network";
import { App as CapApp } from "@capacitor/app";
import { buatKredensial, entriSudahTerkirim, ambilHasilLatar, buatPenyalinLatar } from "../lib/latarBelakang";
import { catatApp, aktifkanLogSDK, mulaiDiagAwal } from "../lib/diagLog";
import { keputusanMuatAwal } from "../lib/syncStatus";
import { seedPeta, pangkasPeta, bolehPangkas, idTerlindung, pangkasTerkonfirmasi } from "../lib/muatAwal";
import { setTahunKontrolTidakTerlihat, LIST_TABLES, arrToMap, mapToArr, kontrolYearOf, encodeEmailKey, decodeEmailKey, hitungAgregatTahunKontrol } from "../lib/dataHelpers";
import { DEFAULT_DAFTAR_AKUN, buatEntryJurnal, buatEntryPembalik } from "../lib/akuntansiHelpers";
import { isSuperAdminEmail } from "../config/superAdmin";
import { gdriveUploadJSON, gdriveDownloadJSON, gdriveDeleteFile } from "../lib/googleDrive";
import { downloadJSON } from "../lib/fileSave";
import { ambilSnapshotServer, simpanBackupCloud, daftarBackupMeta, ambilIsiBackup, jalankanReset, jalankanRestore, snapshotKosong } from "../lib/backupRestore";
import { tglLokal } from "../lib/format";
import { DELTA_AKTIF, WAKTU_SERVER, tandaUntuk, pasangDelta, terapkanUbah } from "../lib/sinkronDelta";
import { pisahRecordProduk, polosProduk, bersihkanProdukHpp, gabungkanHppKeProduk, bangunMigrasiHpp } from "../lib/hppRahasia";
import { akuntansiBerlaku } from "../lib/akuntansiAktif.js";

// [TB-DIAG] Logging sementara untuk melacak kenapa record tutupBuku hilang. Filter Console dengan "[TB]".
const TB = (...a) => { try { console.log("[TB]", new Date().toISOString().slice(11, 23), ...a); } catch { /* noop */ } };
const TBT = (label) => { try { console.log("[TB] " + label + " <- dipanggil dari:\n" + String(new Error().stack).split("\n").slice(2, 9).join("\n")); } catch { /* noop */ } };


export function useDB(user) {
  const [db, setDB] = useState(() => {
    try {
      // Key baru (skema pasca-optimisasi): hanya tabel kecil, selalu ada &
      // selalu ringan. Tabel besar (toko/kontrol) menyusul lewat idbGet di
      // bawah begitu IndexedDB siap (biasanya dalam hitungan puluhan ms).
      const savedSmall = localStorage.getItem("gwg_db_v2_small");
      if (savedSmall) return { ...DB_EMPTY, ...JSON.parse(savedSmall) };
      // Fallback sekali pakai: user lama yang belum pernah tersimpan lewat
      // skema baru (key lama masih menyimpan seluruh db, termasuk tabel
      // besar, dari sebelum patch ini).
      const savedOld = localStorage.getItem("gwg_db_v2");
      return savedOld ? JSON.parse(savedOld) : DB_EMPTY;
    } catch { return DB_EMPTY; }
  });
  // Hidrasi dari IndexedDB begitu tersedia (di render pertama kita hanya
  // sempat membaca localStorage secara sinkron di atas). Kalau IndexedDB
  // punya salinan — misalnya localStorage gagal menyimpan versi terbaru
  // karena kuota penuh — timpa state dengan versi IndexedDB yang lebih
  // lengkap. Ini membuat data offline tetap utuh walau app baru dibuka
  // ulang dalam kondisi tanpa internet sama sekali.
  // Tabel yang sudah diisi dari SERVER tidak ditimpa salinan lama ini (balapan: hidrasi selesai belakangan
  // pada HP lambat / data besar). Pemuatan toko/kontrol dari server juga MENUNGGU hidrasi selesai (maks 20 dtk),
  // supaya jumlah salinan lokal yang dibandingkan akurat dan salinan itu bisa dipakai sebagai seed.
  const hidrasiSelesaiRef = useRef(false);
  const hidrasiRef = useRef(null);
  const dariServerRef = useRef(new Set());
  useEffect(() => {
    let cancelled = false;
    const batas = setTimeout(() => { hidrasiSelesaiRef.current = true; }, 20000);
    idbGet("gwg_db_v2").then((saved) => {
      if (cancelled) return;
      hidrasiRef.current = saved || null;
      if (saved) setDB(prev => {
        const next = { ...prev };
        for (const k of Object.keys(saved)) if (!dariServerRef.current.has(k)) next[k] = saved[k];
        return next;
      });
    }).catch(() => {}).finally(() => { hidrasiSelesaiRef.current = true; clearTimeout(batas); });
    return () => { cancelled = true; clearTimeout(batas); };
  }, []);
  // Salinan terkini `db` untuk pelindung muat awal (dibaca dari callback listener).
  const dbRef = useRef(db);
  dbRef.current = db;
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  const [galatBaca, setGalatBaca] = useState({}); // { tabel: pesan } — lihat lib/galatBaca.js
  const catatBaca = useCallback((id, err) => setGalatBaca(p => catatGalat(p, id, err?.message || String(err))), []);
  const pulihBaca = useCallback((id) => setGalatBaca(p => hapusGalat(p, id)), []);
  // ✅ BARU: dataStillSyncing — BEDA dari `syncing` di atas. `syncing` cuma
  // menandai periode SEBELUM batch pertama tiap tabel "settle" (jeda 900ms
  // tanpa data baru) — begitu itu terjadi, `syncing` langsung jadi false
  // walau tabel besar (kontrol/toko) masih terus menerima record baru
  // secara perlahan di jaringan lambat (trickle). Akibatnya: banner
  // "sedang sinkronisasi" hilang duluan, padahal data (terutama kontrol —
  // sumber revenue utama) masih jauh dari lengkap, sehingga Dashboard/
  // Kontrol/Rekap sempat menampilkan Total Revenue yang HANYA berisi
  // penjualan luar rute (tabel kecil, sudah termuat penuh lewat onValue)
  // karena kontrol (tabel besar, listener per-child) belum selesai —
  // pengguna mengiranya angka final, padahal masih akan terus bertambah.
  // `dataStillSyncing` tetap true selama masih ada aktivitas child_added/
  // changed/removed pada tabel besar, dan baru jadi false setelah jeda
  // tenang (tidak ada record baru) selama SYNC_ACTIVITY_QUIET_MS — dipakai
  // UI untuk tetap menampilkan peringatan & menahan diri menganggap angka
  // revenue sudah final selama itu.
  const SYNC_ACTIVITY_QUIET_MS = 2500;
  // Selama MUAT AWAL jeda tenang diperpanjang: di sinyal lemah jeda >2,5 dtk antar batch itu wajar, dan
  // menganggapnya "selesai" membuat angka parsial tampil seperti final.
  const SYNC_AWAL_QUIET_MS = 10000;
  // ✅ FIX v1 (setelah laporan "input kontrol jadi terasa stuck"): versi
  // paling awal langsung menyalakan `dataStillSyncing=true` di EVENT
  // PERTAMA apa pun — termasuk saat admin sendiri menulis 1 entri kontrol
  // baru, karena Firebase langsung meng-echo tulisan lokal itu balik ke
  // listener (onChildAdded/Changed). Setiap kali flag ini berubah, App.jsx
  // re-render, dan karena Dashboard/TabKontrol/TabRekap semuanya tetap
  // ter-mount (cuma disembunyikan via display:none, bukan di-unmount,
  // supaya state tab lain tidak hilang) dan tidak di-memo, SEMUANYA ikut
  // re-render — termasuk TabKontrol (2700+ baris) & TabRekap (1600+ baris)
  // yang sedang tersembunyi.
  //
  // ❌ FIX v2 (ambang "≥5 event beruntun"): ternyata TIDAK CUKUP — kalau
  // admin input kontrol cepat (mengejar backlog laporan sales dari grup
  // WA), 5+ entri beruntun dalam waktu singkat itu WAJAR terjadi, dan tetap
  // salah kena anggap "sinkronisasi besar" walau itu murni tulisan lokal.
  //
  // ✅ FIX v3 (final, dipakai sekarang): daripada menghitung jumlah event,
  // kita tandai LANGSUNG setiap key yang baru saja DITULIS SENDIRI oleh
  // device ini (lewat addRecord/updateRecord/deleteRecord/save — lihat
  // markLocalWrite di bawah). Saat listener Firebase meng-echo balik
  // tulisan itu, kita cek: kalau key-nya ada di daftar "baru saja ditulis
  // sendiri", event itu DIABAIKAN SAMA SEKALI — tidak dihitung sebagai
  // aktivitas sinkronisasi, seberapa pun cepat/banyak admin menulis.
  // `dataStillSyncing` sekarang HANYA bereaksi terhadap data yang benar-
  // benar datang dari luar (pemuatan awal dari cloud, atau tulisan dari
  // sales/device lain) — bukan echo dari tulisan device ini sendiri.
  const LOCAL_WRITE_TTL_MS = 15000; // seberapa lama sebuah key dianggap "baru saja ditulis sendiri"
  const localWriteKeysRef = useRef(new Map()); // "table:id" -> waktu kedaluwarsa (ms epoch)
  const markLocalWrite = useCallback((table, id) => {
    if (!id) return;
    localWriteKeysRef.current.set(`${table}:${id}`, Date.now() + LOCAL_WRITE_TTL_MS);
  }, []);
  const isRecentLocalWrite = useCallback((table, id) => {
    const key = `${table}:${id}`;
    const exp = localWriteKeysRef.current.get(key);
    if (exp === undefined) return false;
    if (Date.now() > exp) { localWriteKeysRef.current.delete(key); return false; }
    return true;
  }, []);
  const [dataStillSyncing, setDataStillSyncing] = useState(false);
  const deltaTahunRef = useRef(null);
  const naikkanEpoch = async () => {
    if (!DELTA_AKTIF || !firebaseDB) return;
    const { db: rtdb, ref, set } = firebaseDB;
    try { await set(ref(rtdb, "gwg_data/shared/_ubah/epoch"), WAKTU_SERVER); }
    catch (e) { console.warn("Gagal menaikkan epoch sinkron:", e); }
  };
  // Muat awal ditahan (pelindung salinan lokal) sambil terhubung: UI harus tetap menandai "belum lengkap".
  const [muatTertahan, setMuatTertahan] = useState(false);
  const tertahanRef = useRef(new Set());
  const muatAwalSelesaiRef = useRef(false);
  const setTertahan = useCallback((key, ya) => {
    const st = tertahanRef.current;
    if (ya) st.add(key); else st.delete(key);
    setMuatTertahan(st.size > 0);
  }, []);
  const syncActivityTimerRef = useRef(null);
  const markSyncActivity = useCallback((table, id) => {
    if (table && isRecentLocalWrite(table, id)) return; // echo dari tulisan lokal sendiri — abaikan total
    setDataStillSyncing(true);
    if (syncActivityTimerRef.current) clearTimeout(syncActivityTimerRef.current);
    syncActivityTimerRef.current = setTimeout(() => {
      setDataStillSyncing(false);
      if (tertahanRef.current.size === 0) muatAwalSelesaiRef.current = true;
    }, muatAwalSelesaiRef.current ? SYNC_ACTIVITY_QUIET_MS : SYNC_AWAL_QUIET_MS);
  }, [isRecentLocalWrite]);
  // ✅ BARU: khusus menampung penolakan TULIS oleh security rules (bukan
  // gagal baca seperti syncError, dan bukan sekadar offline). Array berisi
  // { path, message, at } — setiap kali Firebase menolak satu perubahan
  // (permission-denied), dicatat di sini SUPAYA TAMPIL JELAS ke pengguna,
  // bukan didiamkan seolah cuma "belum sempat sinkron". Sebelumnya semua
  // jenis error (offline ATAU ditolak rules) diperlakukan SAMA — didiamkan
  // & dicoba lagi tiap 30 detik — sehingga penolakan permanen oleh rules
  // tidak pernah ketahuan pengguna: tampilan lokal sudah kadung berubah
  // (optimistic update), padahal Firebase yang sebenarnya menolaknya, jadi
  // perangkat/akun lain masih melihat data yang lama.
  const [writeDenied, setWriteDenied] = useState([]);
  const clearWriteDenied = useCallback(() => setWriteDenied([]), []);
  // cloudLoaded: true setelah snapshot PERTAMA dari Firebase diterima (baik
  // datanya ada isi atau kosong). Dipakai untuk MENCEGAH logika bootstrap-admin
  // di komponen utama berjalan sebelum kita benar-benar tahu isi database di
  // cloud — supaya tidak terjadi 2 perangkat berbeda mengira tabel "kosong" di
  // saat yang sama lalu masing-masing menambahkan dirinya sebagai Admin baru.
  //
  // ✅ FIX: sebelumnya cek `!firebaseDB` di sini — tapi `firebaseDB` itu
  // variabel module biasa yang baru terisi SETELAH initFirebase() (async)
  // selesai di useAuth. Di render PERTAMA nilainya masih pasti `null`
  // (belum sempat diisi), jadi `!firebaseDB` selalu `true` walau Firebase
  // sebenarnya AKTIF & masih dalam proses sinkron — akibatnya cloudLoaded
  // salah kaprah dianggap "sudah loaded" sejak awal, padahal belum. Ini
  // yang bikin App.jsx mengira role user sudah pasti ("Viewer" sementara,
  // karena user/db.pengguna belum sempat termuat) lalu buru-buru menendang
  // tab manajer-only (Bagi Hasil, dll) ke Dashboard sebelum data asli
  // sempat masuk. `FIREBASE_CONFIGURED` dipakai sebagai gantinya karena
  // nilainya sudah pasti (sinkron, dari config) sejak render pertama.
  const [cloudLoaded, setCloudLoaded] = useState(!FIREBASE_CONFIGURED); // jika Firebase tidak aktif, anggap langsung "loaded" (mode lokal)
  // Menyimpan snapshot mentah PER TABEL dari Firebase (bentuk map/objek apa
  // adanya), supaya saat menulis cukup hitung diff terhadap snapshot ini —
  // tidak perlu menulis ulang tabel yang tidak berubah.
  const remoteRef = useRef({}); // { wilayah: {...}, rute: {...}, ... , stokAwal: {...}, bagiHasilConfig: {...} }
  const basePathRef = useRef(null); // ref ke `gwg_data/shared`
  const deletedUsersRef = useRef({}); // { "email_encoded": true } — email yang sengaja dihapus admin

  // ─── PARTISI TAHUNAN UNTUK "kontrol" ───────────────────────────────────
  // Struktur di Firebase: gwg_data/shared/kontrol/{tahun}/{recordId}
  // (bukan lagi gwg_data/shared/kontrol/{recordId} langsung). Tujuannya
  // supaya klien tidak perlu men-download SELURUH riwayat penjualan
  // bertahun-tahun setiap kali aplikasi dibuka — cukup tahun berjalan +
  // tahun lalu yang otomatis dimuat; tahun-tahun lebih lama dimuat manual
  // saat dibutuhkan (lihat loadKontrolYear di bawah).
  // Di level UI, db.kontrol TETAP berupa array datar gabungan dari semua
  // tahun yang sudah dimuat — jadi seluruh tab/komponen yang sudah ada
  // TIDAK PERLU diubah sama sekali.
  const KONTROL_LIVE_YEARS = 1; // jumlah tahun terbaru yang otomatis live-sync — diturunkan dari 2 supaya hemat kuota unduhan Firebase menjelang pemakaian oleh sales lapangan (tahun lain tetap bisa dimuat manual dari menu Backup)
  const jurnalYearUnsubsRef = useRef({}); // { "2026": () => off(...) } — jurnal tahun lama yang dimuat manual
  const kontrolSeedRef = useRef({}); // { "2026": Set(id seed tak terkonfirmasi server) }
  const kontrolByYearRef = useRef({}); // { "2026": { id1:{...}, id2:{...} }, "2025": {...} }
  const kontrolYearUnsubsRef = useRef({}); // { "2026": () => {...} }
  // Tahun yang SUDAH tercatat di kontrolYearsIndex menurut SERVER (bukan tebakan
  // lokal). Dipakai untuk tidak menulis ulang `kontrolYearsIndex/{tahun}` di
  // setiap input kontrol — tulisan berulang itu menambah beban antrean tanpa guna.
  const kontrolYearsKnownRef = useRef(new Set());
  const indexTahunUpd = (indexKey, y) =>
    (indexKey === "kontrolYearsIndex" && kontrolYearsKnownRef.current.has(String(y))) ? {} : { [`${indexKey}/${y}`]: true };
  const jurnalByYearRef = useRef({}); // { "2026": { id1:{...}, ... } } — sama pola dengan kontrolByYearRef, versi disederhanakan (lihat komentar di listener "jurnalUmum")
  const [loadedKontrolYears, setLoadedKontrolYears] = useState([]); // tahun yang sudah live-sync / dimuat
  const [availableKontrolYears, setAvailableKontrolYears] = useState([]); // semua tahun yang ADA di cloud (dari index ringan)

  // Subscribe Firebase realtime jika user login — SATU listener PER PATH
  // (per tabel), bukan satu listener di root yang mendownload semuanya
  // setiap kali ada perubahan di mana pun.
  useEffect(() => {
    if (!user || !firebaseDB) return;
    const { db: rtdb, ref, onValue, onChildAdded, onChildChanged, onChildRemoved, off, set, get } = firebaseDB;
    // Tabel yang berpotensi tumbuh SANGAT besar (ribuan-ratusan ribu record
    // seiring waktu & jumlah toko): "kontrol" (data penjualan/kunjungan
    // bulanan — bertambah terus setiap bulan x setiap toko) dan "toko"
    // (bisa mencapai 5.000-20.000 baris). Untuk tabel ini kita HINDARI
    // `onValue` di root tabel, karena onValue mengirim ULANG SELURUH isi
    // tabel ke SETIAP klien yang sedang online setiap kali SATU record saja
    // berubah — biaya bandwidth-nya tumbuh sebagai (jumlah record) x
    // (jumlah klien online) x (jumlah perubahan), yang paling cepat
    // menghabiskan kuota gratis Firebase (Spark: 10GB/bulan). Sebagai
    // gantinya kita pakai listener per-child (onChildAdded/Changed/Removed)
    // yang hanya mengirim record yang benar-benar berubah — struktur data
    // di Firebase TETAP SAMA PERSIS, jadi tidak perlu migrasi apa pun.
    const LARGE_TABLES = new Set(["toko"]); // "kontrol" ditangani terpisah (partisi tahun) di bawah
    basePathRef.current = ref(rtdb, `gwg_data/shared`);

    const paths = [...LIST_TABLES, "stokAwal", "bagiHasilConfig", "daftarAkun", "saldoAkunBulanan"];
    const loadedSet = new Set(); // path mana yang sudah memberi snapshot pertama
    setSyncing(true);

    // MIGRASI SATU KALI: jika project ini masih memakai struktur LAMA (satu
    // blob besar tersimpan persis di root "gwg_data/shared", lengkap dengan
    // field seperti wilayah/rute/toko sebagai ARRAY langsung di root), maka
    // tulis ulang sebagai path-path terpisah sebelum listener di bawah mulai
    // membaca. Supaya tidak men-download seluruh root setiap kali ada yang
    // login (mahal untuk database besar), kita cek dulu lewat path KECIL
    // `gwg_data/shared/_migratedV3` — hanya jika flag ini BELUM ada, baru kita
    // baca root sekali untuk migrasi, lalu set flag supaya login-login
    // berikutnya melewati langkah ini sepenuhnya.
    async function migrateIfNeeded() {
      try {
        const flagSnap = await get(ref(rtdb, `gwg_data/shared/_migratedV3`));
        if (flagSnap.val() === true) return; // sudah pernah dimigrasi, skip
        const rootSnap = await get(ref(rtdb, `gwg_data/shared`));
        const rootVal = rootSnap.val();
        const isOldShape = rootVal && LIST_TABLES.some(key => Array.isArray(rootVal[key]));
        if (isOldShape) {
          // PENTING: hanya tulis ulang key yang BENAR-BENAR ada (berbentuk array)
          // di rootVal. JANGAN looping semua LIST_TABLES tanpa pengecekan —
          // kalau root hanya berisi sebagian tabel (misal hasil import JSON
          // parsial / restrukturisasi manual lewat Firebase Console yang hanya
          // menyertakan sebagian data), arrToMap(undefined) akan menghasilkan
          // {} kosong dan ITU AKAN MENIMPA / MENGHAPUS data tabel lain yang
          // sebenarnya masih valid tersimpan di path-nya masing-masing. Ini
          // adalah akar bug "data lama hilang setelah deploy JSON baru".
          const writes = {};
          LIST_TABLES.forEach(key => {
            if (Array.isArray(rootVal[key])) writes[key] = arrToMap(rootVal[key]);
          });
          if (rootVal.stokAwal !== undefined) writes.stokAwal = rootVal.stokAwal || {};
          if (rootVal.bagiHasilConfig !== undefined) writes.bagiHasilConfig = rootVal.bagiHasilConfig ?? null;
          if (Object.keys(writes).length > 0) {
            await Promise.all(Object.entries(writes).map(([key, val]) =>
              set(ref(rtdb, `gwg_data/shared/${key}`), val)
            ));
          }
        }
        await set(ref(rtdb, `gwg_data/shared/_migratedV3`), true); // tandai selesai, walau tidak ada yang dimigrasi
      } catch (e) {
        console.warn("Migrasi struktur lama gagal (akan tetap lanjut baca per-path):", e);
      }
    }

    const unsubs = [];
    migrateIfNeeded().finally(() => {
      // Subscribe listener untuk daftar email yang sudah dihapus admin,
      // agar auto-register tidak mendaftarkan ulang pengguna yang dihapus.
      // PENTING: ikutkan "deletedUsers" ke dalam loadedSet tracking supaya
      // cloudLoaded tidak di-set true sebelum blacklist ini selesai diterima
      // dari Firebase — mencegah race condition di mana auto-register jalan
      // saat deletedUsersRef masih kosong meski pengguna sudah ada di blacklist.
      const deletedRef = ref(rtdb, `gwg_data/shared/deletedUsers`);
      const tandaiDeletedUsers = () => {
        loadedSet.add("deletedUsers");
        if (loadedSet.size >= paths.length + 1) { // +1 untuk deletedUsers
          setSyncing(false);
          setCloudLoaded(true);
        }
      };
      const unsubDeleted = onValue(deletedRef, snap => {
        deletedUsersRef.current = snap.val() || {};
        tandaiDeletedUsers();
      }, tandaiDeletedUsers); // Sales/Viewer memang tidak boleh membacanya
      unsubs.push(() => off(deletedRef));

      const markLoadedAndFlush = (key) => {
        loadedSet.add(key);
        setLastSync(new Date());
        if (loadedSet.size >= paths.length + 1) { // +1 karena deletedUsers juga dihitung
          setSyncing(false);
          setCloudLoaded(true);
        }
      };

      // ── Pelindung muat awal (toko & kontrol) ──
      // Kasus nyata: sinyal hilang/sangat lambat saat app memuat → aliran data diam/kosong
      // dikira "server kosong" → db.toko/db.kontrol dan IndexedDB TERTIMPA kosong/sebagian,
      // sehingga tidak bisa input kontrol. Selama tak terhubung (atau hasil kosong/menyusut
      // tajam sebelum koneksi stabil 45 dtk) salinan lokal DIPERTAHANKAN. Lihat keputusanMuatAwal.
      const muat = { aktif: false, terhubung: false, sejak: 0, pernahPutus: false, pendengar: new Set() };
      muat.putuskan = (jumlahBaru, jumlahLokal) => keputusanMuatAwal({
        terhubung: muat.aktif ? muat.terhubung : true, // pemantau gagal dipasang → perilaku lama
        jumlahBaru, jumlahLokal,
        lamaTerhubungMs: muat.terhubung ? Date.now() - muat.sejak : 0,
      });
      try {
        const uConn = onValue(ref(rtdb, ".info/connected"), snap => {
          const t = snap.val() === true;
          if (t) {
            muat.terhubung = true; muat.sejak = Date.now();
            muat.pendengar.forEach(p => { try { p(muat.pernahPutus); } catch { /* abaikan */ } });
          } else {
            if (muat.terhubung) muat.pernahPutus = true;
            muat.terhubung = false;
          }
        });
        muat.aktif = true;
        if (typeof uConn === "function") unsubs.push(uConn);
      } catch { /* tanpa pemantau → perilaku lama */ }

      // ── Sinkron inkremental (lihat lib/sinkronDelta.js) ──
      let epochDelta = 0;
      const pendelta = new Map();
      const jalankanDelta = ({ label, key, path, tanda, tahun, siap }) => {
        let berhenti = () => {}, batal = false;
        const milik = (rec) => tahun == null || kontrolYearOf(rec) === tahun;
        const lokal = () => { const a = dbRef.current?.[key]; return ((a && a.length) ? a : (hidrasiRef.current?.[key] || [])).filter(milik); };
        const terapkan = ({ penuh, data, lindung }) => new Promise((ok) => {
          dariServerRef.current.add(key);
          setDB(prev => {
            const dasar = (prev[key] && prev[key].length) ? prev[key] : (hidrasiRef.current?.[key] || []);
            let ubah = data;
            if (penuh) {
              ubah = { ...data };
              dasar.filter(milik).forEach(r => { if (!(r.id in data)) ubah[r.id] = null; });
              lindung.forEach(id => { delete ubah[id]; });
            }
            Object.keys(ubah).forEach(id => markSyncActivity(key, id));
            const next = { ...prev, [key]: terapkanUbah(dasar, ubah) };
            saveLocalDB(next); flushLocalDBNow();
            setTimeout(ok, 0);
            return next;
          });
        });
        const mulai = () => {
          if (batal) return;
          if (!hidrasiSelesaiRef.current) { setTimeout(mulai, 300); return; }
          setTertahan(`delta-${label}`, true); // tampilkan "masih sinkron" sampai susulan selesai
          berhenti = pasangDelta({
            tuntas: () => setTertahan(`delta-${label}`, false),
            fb: firebaseDB, base: "gwg_data/shared", path, tanda, epoch: epochDelta, terapkan, siap,
            simpanan: { baca: () => idbGet(`gwg_delta_${label}`).catch(() => null), tulis: (v) => idbSet(`gwg_delta_${label}`, v) },
            jumlahLokal: () => lokal().length,
            terlindung: async () => idTerlindung(await queueGetAll(), key, tahun),
            galat: (e) => { catatBaca(label, e); siap(); },
            pulih: () => pulihBaca(label),
          });
        };
        pendelta.set(label, () => { berhenti(); mulai(); });
        mulai();
        return () => { batal = true; berhenti(); pendelta.delete(label); setTertahan(`delta-${label}`, false); };
      };
      if (DELTA_AKTIF) {
        // Epoch naik setelah reset/restore/arsip → semua perangkat unduh penuh.
        let pertama = true;
        unsubs.push(onValue(ref(rtdb, "gwg_data/shared/_ubah/epoch"), snap => {
          const v = snap.val() || 0;
          const berubah = !pertama && v !== epochDelta;
          epochDelta = v;
          if (pertama) { pertama = false; paths.forEach(pasang); }
          else if (berubah) pendelta.forEach(ulang => ulang());
        }, (err) => { catatBaca("_ubah/epoch", err); if (pertama) { pertama = false; paths.forEach(pasang); } }));
      }

      deltaTahunRef.current = (year) => {
        const stop = jalankanDelta({ label: `kontrol_${year}`, key: "kontrol", path: `kontrol/${year}`, tanda: `kontrol_${year}`, tahun: year,
          siap: () => setLoadedKontrolYears(prev => prev.includes(year) ? prev : [...prev, year].sort()) });
        kontrolYearUnsubsRef.current[year] = stop; unsubs.push(stop);
      };

      const pasang = (key) => {
        const r = ref(rtdb, `gwg_data/shared/${key}`);

        if (DELTA_AKTIF && key === "toko") {
          unsubs.push(jalankanDelta({ label: "toko", key, path: "toko", tanda: "toko", siap: () => markLoadedAndFlush(key) }));
          return;
        }

        if (key === "kontrol") {
          // ── "kontrol" dipartisi per-tahun: gwg_data/shared/kontrol/{tahun}/{id} ──
          // Kita hanya live-sync tahun berjalan + KONTROL_LIVE_YEARS-1 tahun
          // sebelumnya secara otomatis. Tahun-tahun lebih lama BELUM dimuat
          // sampai admin memanggil loadKontrolYear(tahun) secara eksplisit
          // (lihat tombol "Muat Data Tahun Lama" di menu Cadangan/Admin).
          const thisYear = new Date().getFullYear();
          const liveYears = Array.from({ length: KONTROL_LIVE_YEARS }, (_, i) => String(thisYear - i));

          const recomputeKontrolArr = () => {
            const merged = {};
            Object.values(kontrolByYearRef.current).forEach(yearMap => {
              Object.assign(merged, yearMap);
            });
            remoteRef.current.kontrol = merged;
            dariServerRef.current.add("kontrol");
            setDB(prev => {
              const next = { ...prev, kontrol: mapToArr(merged) };
              saveLocalDB(next);
              return next;
            });
          };

          const attachYearListener = (year, { countTowardBoot } = {}) => {
            if (kontrolYearUnsubsRef.current[year]) return; // sudah aktif
            if (DELTA_AKTIF) {
              const stop = jalankanDelta({ label: `kontrol_${year}`, key: "kontrol", path: `kontrol/${year}`, tanda: `kontrol_${year}`, tahun: year,
                siap: () => { setLoadedKontrolYears(prev => prev.includes(year) ? prev : [...prev, year].sort()); if (countTowardBoot) markLoadedAndFlush("kontrol"); } });
              kontrolYearUnsubsRef.current[year] = stop; unsubs.push(stop);
              return;
            }
            const yr = ref(rtdb, `gwg_data/shared/kontrol/${year}`);
            kontrolByYearRef.current[year] = kontrolByYearRef.current[year] || {};
            let settleTimer = null, postSettleTimer = null, cekUlang = null, firstBatchDone = false;
            // Seed dari salinan lokal tahun ini (lihat lib/muatAwal.js) + pemangkasan item yang tak dikonfirmasi server.
            const seed = new Set(); kontrolSeedRef.current[year] = seed;
            let seedAwal = 0, kejadianTerakhir = Date.now(), pangkasTimer = null, sudahPangkas = false;
            const ambilLokal = () => {
              const a = dbRef.current?.kontrol;
              return ((a && a.length) ? a : (hidrasiRef.current?.kontrol || [])).filter(rec => kontrolYearOf(rec) === year);
            };
            const jumlahServer = () => Object.keys(kontrolByYearRef.current[year] || {}).length - seed.size;
            const cekPangkas = async () => {
              if (sudahPangkas || !firstBatchDone) return;
              if (seed.size === 0) { sudahPangkas = true; if (pangkasTimer) clearInterval(pangkasTimer); return; }
              const kondisi = { terhubung: muat.terhubung, lamaTerhubungMs: muat.terhubung ? Date.now() - muat.sejak : 0,
                diamMs: Date.now() - kejadianTerakhir, jumlahServer: jumlahServer(), seedAwal };
              if (!bolehPangkas({ ...kondisi, ambang: 0 })) return;
              let antre;
              try { antre = await queueGetAll(); } catch { return; } // tak bisa memastikan antrean → jangan pangkas
              const lindung = idTerlindung(antre, "kontrol", year);
              const n = bolehPangkas(kondisi)
                ? pangkasPeta(kontrolByYearRef.current[year], seed, lindung)
                : await pangkasTerkonfirmasi(kontrolByYearRef.current[year], seed, lindung, async (id) => (await get(ref(rtdb, `gwg_data/shared/kontrol/${year}/${id}`))).val());
              if (n > 0) { catatApp("salinan lokal kontrol dipangkas (tak ada di server)", year, n); recomputeKontrolArr(); }
              if (seed.size === 0) { sudahPangkas = true; if (pangkasTimer) clearInterval(pangkasTimer); }
            };
            const cobaTerima = () => {
              if (firstBatchDone) return;
              if (!hidrasiSelesaiRef.current) { settleTimer = setTimeout(cobaTerima, 300); return; } // tunggu salinan lokal terbaca
              const baru = jumlahServer();
              const lokal = ambilLokal().length;
              if (muat.putuskan(baru, lokal) === "tahan") {
                catatApp("muat awal kontrol ditahan (salinan lokal dipertahankan): server", baru, "lokal", lokal);
                setTertahan("kontrol", !!muat.terhubung);
                if (countTowardBoot) markLoadedAndFlush("kontrol"); // app tetap bisa dipakai dgn salinan lokal
                if (cekUlang) clearTimeout(cekUlang);
                cekUlang = setTimeout(cobaTerima, 15000);
                return;
              }
              firstBatchDone = true;
              setTertahan("kontrol", false);
              seedAwal = seedPeta(kontrolByYearRef.current[year], seed, ambilLokal());
              recomputeKontrolArr();
              setLoadedKontrolYears(prev => prev.includes(year) ? prev : [...prev, year].sort());
              if (countTowardBoot) markLoadedAndFlush("kontrol");
              if (!pangkasTimer && !sudahPangkas) pangkasTimer = setInterval(cekPangkas, 15000);
            };
            const settle = () => {
              if (settleTimer) clearTimeout(settleTimer);
              // ✅ Diperpanjang (dari 400ms) — sama alasannya seperti tabel
              // toko: di jaringan sangat lambat, jeda alami antar-batch data
              // yang masih mengalir jangan sampai dikira "sudah selesai".
              settleTimer = setTimeout(cobaTerima, 900);
            };
            // ✅ Setelah batch pertama, update-update berikutnya juga
            // di-debounce (bukan recompute per record) — supaya ribuan
            // entri kontrol yang masih mengalir di jaringan lambat tidak
            // memicu render+hitung-ulang satu-satu (lag).
            const recomputeDebounced = () => {
              if (postSettleTimer) clearTimeout(postSettleTimer);
              postSettleTimer = setTimeout(recomputeKontrolArr, 300);
            };
            const uAdd = onChildAdded(yr, snap => {
              kontrolByYearRef.current[year][snap.key] = snap.val(); seed.delete(snap.key); kejadianTerakhir = Date.now();
              markSyncActivity("kontrol", snap.key);
              if (!firstBatchDone) settle(); else recomputeDebounced();
            }, (err) => { catatBaca(`kontrol/${year}`, err); if (countTowardBoot) markLoadedAndFlush("kontrol"); });
            onChildChanged(yr, snap => { kontrolByYearRef.current[year][snap.key] = snap.val(); seed.delete(snap.key); kejadianTerakhir = Date.now(); markSyncActivity("kontrol", snap.key); if (firstBatchDone) recomputeDebounced(); });
            onChildRemoved(yr, snap => { delete kontrolByYearRef.current[year][snap.key]; seed.delete(snap.key); kejadianTerakhir = Date.now(); markSyncActivity("kontrol", snap.key); if (firstBatchDone) recomputeDebounced(); });
            // ✅ Diperpanjang (dari 3 detik) — sama alasannya seperti tabel
            // toko: di jaringan sangat lambat, record pertama yang memang
            // ada tapi belum sempat tiba jangan sampai dikira "tahun ini
            // kosong".
            const emptyFallback = setTimeout(cobaTerima, 12000);
            // Sambung ulang setelah putus saat muat awal → nilai ulang begitu aliran diam.
            const pendengar = (kembali) => { if (kembali && !firstBatchDone) settle(); };
            muat.pendengar.add(pendengar);
            kontrolYearUnsubsRef.current[year] = () => { off(yr); muat.pendengar.delete(pendengar); if (settleTimer) clearTimeout(settleTimer); if (postSettleTimer) clearTimeout(postSettleTimer); if (cekUlang) clearTimeout(cekUlang); if (pangkasTimer) clearInterval(pangkasTimer); clearTimeout(emptyFallback); };
            unsubs.push(kontrolYearUnsubsRef.current[year]);
          };

          // Index ringan berisi daftar SEMUA tahun yang punya data (tanpa
          // perlu download isi datanya) — dipakai untuk menampilkan pilihan
          // "muat data tahun lama" di UI tanpa biaya bandwidth besar.
          const idxRef = ref(rtdb, `gwg_data/shared/kontrolYearsIndex`);
          const unsubIdx = onValue(idxRef, snap => {
            const val = snap.val() || {};
            kontrolYearsKnownRef.current = new Set(Object.keys(val));
            setAvailableKontrolYears(Object.keys(val).sort());
          });
          unsubs.push(() => off(idxRef));

          liveYears.forEach(y => attachYearListener(y, { countTowardBoot: true }));
          return;
        }

        if (key === "jurnalUmum") {
          // ── "jurnalUmum" dipartisi per-tahun sama seperti "kontrol" di
          // atas (field `.tanggal`, lewat kontrolYearOf()), TAPI disederhana­
          // kan: baca via onValue per tahun langsung (bukan listener
          // child_added/changed/removed inkremental). Volumenya di Fase 1
          // ini jauh lebih kecil dari kontrol, jadi belum perlu optimasi
          // sebesar itu — bisa di-upgrade ke pola kontrol persis kalau nanti
          // volume jurnal membesar signifikan (mis. setelah bertahun-tahun).
          const thisYear = new Date().getFullYear();
          const liveYears = Array.from({ length: KONTROL_LIVE_YEARS }, (_, i) => String(thisYear - i));
          const recomputeJurnalArr = () => {
            const merged = {};
            Object.values(jurnalByYearRef.current).forEach(yearMap => Object.assign(merged, yearMap));
            remoteRef.current.jurnalUmum = merged;
            setDB(prev => {
              const next = { ...prev, jurnalUmum: mapToArr(merged) };
              saveLocalDB(next);
              return next;
            });
          };
          liveYears.forEach(year => {
            const yr = ref(rtdb, `gwg_data/shared/jurnalUmum/${year}`);
            const unsub = onValue(yr, snap => {
              jurnalByYearRef.current[year] = snap.val() || {};
              recomputeJurnalArr();
              markLoadedAndFlush(key);
            }, (err) => { catatBaca(`${key}/${year}`, err); markLoadedAndFlush(key); });
            unsubs.push(() => off(yr));
          });
          return;
        }

        if (LARGE_TABLES.has(key)) {
          // ── Sinkronisasi INKREMENTAL untuk tabel besar (kontrol/toko) ──
          const localMap = {};
          // Seed dari salinan lokal (lihat lib/muatAwal.js): peta tidak lagi hanya berisi yang SUDAH tiba dari server,
          // sehingga hasil parsial di sinyal lemah tidak menyusutkan daftar toko / salinan lokal.
          const seed = new Set();
          let seedAwal = 0, kejadianTerakhir = Date.now(), pangkasTimer = null, sudahPangkas = false;
          const ambilLokal = () => { const a = dbRef.current?.[key]; return (a && a.length) ? a : (hidrasiRef.current?.[key] || []); };
          const jumlahServer = () => Object.keys(localMap).length - seed.size;
          let settleTimer = null;
          let postSettleTimer = null; // ✅ debounce update SETELAH batch pertama juga
          let cekUlang = null;
          let firstBatchDone = false;

          const flushToState = () => {
            remoteRef.current[key] = { ...localMap };
            dariServerRef.current.add(key);
            setDB(prev => {
              const next = { ...prev, [key]: mapToArr(localMap) };
              saveLocalDB(next);
              return next;
            });
          };

          // ✅ Sebelumnya, SETELAH batch pertama "settle", setiap 1 record baru
          // yang datang (child_added/changed/removed) langsung memicu
          // flushToState() satu-satu — untuk tabel beribu-ribu baris (toko)
          // di jaringan lambat, ini berarti ratusan render+tulis-localStorage
          // berturut-turut = lag parah yang dikeluhkan pengguna. Sekarang
          // update-update ini juga digabung (debounce ~300ms) seperti batch
          // pertama, supaya render/tulis-localStorage terjadi sekali per
          // "gerombolan" perubahan, bukan per record.
          const flushToStateDebounced = () => {
            if (postSettleTimer) clearTimeout(postSettleTimer);
            postSettleTimer = setTimeout(flushToState, 300);
          };

          // Pangkas item seed yang tak pernah dikonfirmasi server (mis. toko dihapus di server saat HP offline) —
          // hanya bila koneksi stabil & aliran diam lama, dan tidak untuk item yang masih menunggu di antrean kirim.
          const cekPangkas = async () => {
            if (sudahPangkas || !firstBatchDone) return;
            if (seed.size === 0) { sudahPangkas = true; if (pangkasTimer) clearInterval(pangkasTimer); return; }
            const kondisi = { terhubung: muat.terhubung, lamaTerhubungMs: muat.terhubung ? Date.now() - muat.sejak : 0,
              diamMs: Date.now() - kejadianTerakhir, jumlahServer: jumlahServer(), seedAwal };
            if (!bolehPangkas({ ...kondisi, ambang: 0 })) return;
            let antre;
            try { antre = await queueGetAll(); } catch { return; } // tak bisa memastikan antrean → jangan pangkas
            const lindung = idTerlindung(antre, key);
            const n = bolehPangkas(kondisi)
              ? pangkasPeta(localMap, seed, lindung)
              : await pangkasTerkonfirmasi(localMap, seed, lindung, async (id) => (await get(ref(rtdb, `gwg_data/shared/${key}/${id}`))).val());
            if (n > 0) { catatApp("salinan lokal", key, "dipangkas (tak ada di server):", n); flushToState(); }
            if (seed.size === 0) { sudahPangkas = true; if (pangkasTimer) clearInterval(pangkasTimer); }
          };

          const cobaTerima = () => {
            if (firstBatchDone) return;
            if (!hidrasiSelesaiRef.current) { settleTimer = setTimeout(cobaTerima, 300); return; } // tunggu salinan lokal terbaca
            const baru = jumlahServer();
            const lokal = ambilLokal().length;
            if (muat.putuskan(baru, lokal) === "tahan") {
              catatApp("muat awal", key, "ditahan (salinan lokal dipertahankan): server", baru, "lokal", lokal);
              setTertahan(key, !!muat.terhubung);
              markLoadedAndFlush(key); // app tetap bisa dipakai dgn salinan lokal
              if (cekUlang) clearTimeout(cekUlang);
              cekUlang = setTimeout(cobaTerima, 15000);
              return;
            }
            firstBatchDone = true;
            setTertahan(key, false);
            seedAwal = seedPeta(localMap, seed, ambilLokal());
            flushToState();
            markLoadedAndFlush(key);
            if (!pangkasTimer && !sudahPangkas) pangkasTimer = setInterval(cekPangkas, 15000);
          };

          const scheduleSettle = () => {
            // Selama listener child_added masih "membanjir" data awal
            // (initial sync), tunda update UI sampai aliran berhenti
            // sejenak tanpa event baru — supaya kita tidak re-render ribuan
            // kali saat load pertama, dan supaya kita tahu kapan "loading
            // awal" boleh dianggap selesai. Jeda diperpanjang (dari 400ms)
            // supaya di jaringan sangat lambat (mis. <1 KB/dtk), jeda alami
            // antar-batch data yang masih mengalir tidak salah dikira "sudah
            // selesai" padahal masih banyak record berikutnya dalam perjalanan.
            if (settleTimer) clearTimeout(settleTimer);
            settleTimer = setTimeout(cobaTerima, 900);
          };

          const unsubAdd = onChildAdded(r, snap => {
            localMap[snap.key] = snap.val(); seed.delete(snap.key); kejadianTerakhir = Date.now();
            markSyncActivity(key, snap.key);
            if (!firstBatchDone) scheduleSettle();
            else flushToStateDebounced();
          }, (err) => { catatBaca(key, err); markLoadedAndFlush(key); });

          const unsubChg = onChildChanged(r, snap => {
            localMap[snap.key] = snap.val(); seed.delete(snap.key); kejadianTerakhir = Date.now();
            markSyncActivity(key, snap.key);
            if (firstBatchDone) flushToStateDebounced();
          });

          const unsubRem = onChildRemoved(r, snap => {
            delete localMap[snap.key]; seed.delete(snap.key); kejadianTerakhir = Date.now();
            markSyncActivity(key, snap.key);
            if (firstBatchDone) flushToStateDebounced();
          });

          // Jika tabel kosong (toko baru / kontrol belum pernah diisi),
          // child_added tidak akan pernah terpanggil sama sekali — pasang
          // fallback timer supaya bootstrap tidak menunggu selamanya.
          // Diperpanjang (dari 3 detik) supaya di jaringan sangat lambat,
          // record PERTAMA yang memang ada tapi belum sempat tiba tidak
          // keliru dianggap "tabel ini kosong" — itu akar masalah Dashboard
          // sempat menampilkan "0 toko" padahal datanya ada, cuma lambat.
          const emptyFallback = setTimeout(cobaTerima, 12000);
          const pendengar = (kembali) => { if (kembali && !firstBatchDone) scheduleSettle(); };
          muat.pendengar.add(pendengar);

          unsubs.push(() => { off(r); muat.pendengar.delete(pendengar); if (settleTimer) clearTimeout(settleTimer); if (postSettleTimer) clearTimeout(postSettleTimer); if (cekUlang) clearTimeout(cekUlang); if (pangkasTimer) clearInterval(pangkasTimer); clearTimeout(emptyFallback); });
          return;
        }

        // ── Tabel kecil (wilayah/rute/produk/pengguna/dst): tetap pakai
        // onValue seperti semula — aman karena ukurannya tidak akan
        // membesar signifikan seiring waktu. ──
        let lepasBarisSendiri = null;
        const unsub = onValue(r, snap => {
          dariServerRef.current.add(key);
          const val = snap.val();
          if (key === "tutupBuku") TB("onValue tutupBuku dari server, id =", JSON.stringify(Object.keys(val || {})));
          remoteRef.current[key] = val;
          setDB(prev => {
            const next = { ...prev };
            if (LIST_TABLES.includes(key)) next[key] = mapToArr(val);
            else next[key] = val ?? ((key === "stokAwal" || key === "daftarAkun" || key === "saldoAkunBulanan") ? {} : null);
            saveLocalDB(next);
            return next;
          });
          markLoadedAndFlush(key);
        }, (err) => {
          if (key === "pengaturan" && /permission/i.test(err.message)) { markLoadedAndFlush(key); return; }
          // Sales/Viewer tidak boleh membaca seluruh daftar pengguna: pantau baris miliknya saja,
          // supaya role dan izinnya tetap terbarui langsung.
          if (key === "pengguna" && /permission/i.test(err.message) && user?.email) {
            const idSendiri = "U_" + encodeEmailKey(user.email.toLowerCase());
            const rs = ref(rtdb, `gwg_data/shared/pengguna/${idSendiri}`);
            onValue(rs, snap => {
              const baris = snap.val();
              remoteRef.current.pengguna = baris ? { [idSendiri]: baris } : null;
              setDB(prev => {
                const next = { ...prev, pengguna: baris ? [baris] : [] };
                saveLocalDB(next);
                return next;
              });
              markLoadedAndFlush(key);
            }, (e) => { catatBaca(key, e); markLoadedAndFlush(key); });
            lepasBarisSendiri = () => off(rs);
            return;
          }
          setSyncing(false);
          catatBaca(key, err);
          setCloudLoaded(true); // gagal konek pun jangan sampai bootstrap menunggu selamanya
        });
        unsubs.push(() => { off(r); lepasBarisSendiri?.(); });
      };
      if (!DELTA_AKTIF) paths.forEach(pasang);
    });

    return () => {
      unsubs.forEach(fn => fn());
      setGalatBaca({});
      basePathRef.current = null;
      remoteRef.current = {};
      tertahanRef.current.clear(); setMuatTertahan(false);
      if (syncActivityTimerRef.current) clearTimeout(syncActivityTimerRef.current);
    };
  }, [user]);

  // Memuat data kontrol satu tahun tertentu SECARA MANUAL (dipanggil dari
  // tombol UI), untuk tahun-tahun lama yang tidak otomatis live-sync.
  // Setelah dimuat, tahun itu ikut live-sync juga (listener tetap aktif
  // sampai komponen unmount/logout), dan langsung ikut tergabung ke
  // db.kontrol seperti tahun-tahun lain — tidak perlu ubah kode tab manapun.
  const loadKontrolYear = useCallback((year) => {
    if (!user || !firebaseDB) return;
    year = String(year);
    if (kontrolYearUnsubsRef.current[year]) return; // sudah dimuat
    const { db: rtdb, ref, onChildAdded, onChildChanged, onChildRemoved, off } = firebaseDB;
    const yr = ref(rtdb, `gwg_data/shared/kontrol/${year}`);
    if (DELTA_AKTIF) {
      deltaTahunRef.current?.(year);
    } else {
    kontrolByYearRef.current[year] = kontrolByYearRef.current[year] || {};
    let settleTimer = null, postSettleTimer = null, firstBatchDone = false;
    const recompute = () => {
      const merged = {};
      Object.values(kontrolByYearRef.current).forEach(m => Object.assign(merged, m));
      remoteRef.current.kontrol = merged;
      setDB(prev => {
        const next = { ...prev, kontrol: mapToArr(merged) };
        saveLocalDB(next);
        return next;
      });
    };
    // ✅ Update setelah batch pertama juga di-debounce (bukan per record) —
    // supaya di jaringan lambat tidak lag; dan jeda settle/empty-fallback
    // diperpanjang supaya tidak keliru dianggap "sudah selesai/kosong"
    // padahal data masih dalam perjalanan (lihat penjelasan yang sama di
    // listener tahun berjalan/toko di atas).
    const recomputeDebounced = () => {
      if (postSettleTimer) clearTimeout(postSettleTimer);
      postSettleTimer = setTimeout(recompute, 300);
    };
    // ✅ FIX gerbang muat tahun lama: sebelumnya fallback 12 dtk / settle 900ms langsung
    // recompute() walau belum ada satu record pun dari server (sinyal putus/lemah) →
    // salinan lokal tahun itu tertimpa kosong. Sekarang: bila server belum memberi record
    // dan (socket tidak tersambung ATAU salinan lokal tahun ini ada), TAHAN & coba lagi 15 dtk.
    const tahunAdaDiLokal = () => (dbRef.current?.kontrol || []).some(k => String(k.tanggal || "").startsWith(year));
    const terima = () => {
      if (firstBatchDone) return;
      const baru = Object.keys(kontrolByYearRef.current[year] || {}).length;
      if (baru === 0 && (terhubungRef.current !== true || tahunAdaDiLokal())) {
        catatApp("muat tahun", year, "ditahan (salinan lokal dipertahankan): server 0, terhubung", terhubungRef.current);
        if (settleTimer) clearTimeout(settleTimer);
        settleTimer = setTimeout(terima, 15000);
        return;
      }
      firstBatchDone = true;
      recompute();
      setLoadedKontrolYears(prev => prev.includes(year) ? prev : [...prev, year].sort());
    };
    const settle = () => {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(terima, 900);
    };
    onChildAdded(yr, snap => { kontrolByYearRef.current[year][snap.key] = snap.val(); markSyncActivity("kontrol", snap.key); if (!firstBatchDone) settle(); else recomputeDebounced(); });
    onChildChanged(yr, snap => { kontrolByYearRef.current[year][snap.key] = snap.val(); markSyncActivity("kontrol", snap.key); if (firstBatchDone) recomputeDebounced(); });
    onChildRemoved(yr, snap => { delete kontrolByYearRef.current[year][snap.key]; markSyncActivity("kontrol", snap.key); if (firstBatchDone) recomputeDebounced(); });
    setTimeout(terima, 12000);
    kontrolYearUnsubsRef.current[year] = () => { off(yr); if (settleTimer) clearTimeout(settleTimer); if (postSettleTimer) clearTimeout(postSettleTimer); };

    }

    // ✅ Jurnal umum tahun yang sama IKUT dimuat. Sebelumnya hanya kontrol yang dimuat, sehingga saldo akuntansi /
    // neraca (snapshot bulan tertutup + jurnal yang termuat) kehilangan jurnal tahun lama tanpa ada jalan memuatnya.
    if (jurnalByYearRef.current[year] === undefined && !jurnalYearUnsubsRef.current[year]) {
      const { onValue } = firebaseDB;
      const jr = ref(rtdb, `gwg_data/shared/jurnalUmum/${year}`);
      onValue(jr, snap => {
        jurnalByYearRef.current[year] = snap.val() || {};
        // Tunggu jurnal tahun berjalan tiba dulu (listener-nya menggabungkan semua tahun) supaya state tidak
        // sempat hanya berisi tahun lama.
        if (jurnalByYearRef.current[String(new Date().getFullYear())] === undefined) return;
        const merged = {};
        Object.values(jurnalByYearRef.current).forEach(m => Object.assign(merged, m));
        remoteRef.current.jurnalUmum = merged;
        setDB(prev => { const next = { ...prev, jurnalUmum: mapToArr(merged) }; saveLocalDB(next); return next; });
      }, (err) => catatBaca(`jurnalUmum/${year}`, err));
      jurnalYearUnsubsRef.current[year] = () => off(jr);
    }
  }, [user]);

  // ─────────────────────────────────────────────────────────────────────
  // MIGRASI STRUKTUR "kontrol" LAMA (flat: kontrol/{id}) → PARTISI TAHUN
  // (kontrol/{tahun}/{id}). Dipanggil MANUAL oleh Admin lewat tombol khusus
  // (bukan otomatis saat login) karena ini operasi besar & sekali jalan —
  // lebih aman diawasi langsung daripada berjalan diam-diam di background.
  // Aman dijalankan berkali-kali (idempotent): kalau data lama sudah tidak
  // ada di root flat, migrasi akan langsung melapor "tidak ada yang perlu
  // dimigrasi" tanpa melakukan apa-apa.
  // Urutan aman: (1) baca semua data lama, (2) tulis ke path tahun baru,
  // (3) BARU setelah tulis berhasil, hapus data lama dari root flat.
  // Backup otomatis harian tetap menyimpan salinan penuh sebelum ini, dan
  // sangat disarankan menekan "Unduh Backup Sekarang" secara manual dulu
  // sebelum menjalankan migrasi ini.
  const runKontrolYearMigration = useCallback(async () => {
    if (!user || !firebaseDB) return { ok: false, message: "Tidak ada koneksi cloud." };
    const { db: rtdb, ref, get, set } = firebaseDB;
    try {
      const rootSnap = await get(ref(rtdb, `gwg_data/shared/kontrol`));
      const rootVal = rootSnap.val() || {};
      // Pisahkan: key yang berbentuk TAHUN (4 digit, sudah dipartisi) vs
      // key yang berbentuk ID record lama (flat, masih perlu dimigrasi).
      const oldFlatEntries = Object.entries(rootVal).filter(([k, v]) => !/^\d{4}$/.test(k) && v && typeof v === "object");
      if (oldFlatEntries.length === 0) {
        await naikkanEpoch();
        return { ok: true, message: "Tidak ada data lama untuk dimigrasi — struktur sudah rapi." };
      }
      const byYear = {};
      oldFlatEntries.forEach(([id, rec]) => {
        const y = kontrolYearOf(rec);
        (byYear[y] = byYear[y] || {})[id] = rec;
      });
      // Tahap 1: tulis ke struktur baru (MERGE per tahun, tidak menimpa
      // tahun yang mungkin sudah sebagian terisi dari migrasi sebelumnya).
      for (const [year, recs] of Object.entries(byYear)) {
        const existingSnap = await get(ref(rtdb, `gwg_data/shared/kontrol/${year}`));
        const merged = { ...(existingSnap.val() || {}), ...recs };
        await set(ref(rtdb, `gwg_data/shared/kontrol/${year}`), merged);
        await set(ref(rtdb, `gwg_data/shared/kontrolYearsIndex/${year}`), true);
      }
      // Tahap 2: verifikasi tulisan berhasil sebelum menghapus data lama.
      for (const [year, recs] of Object.entries(byYear)) {
        const checkSnap = await get(ref(rtdb, `gwg_data/shared/kontrol/${year}`));
        const checkVal = checkSnap.val() || {};
        const missing = Object.keys(recs).filter(id => !checkVal[id]);
        if (missing.length > 0) {
          return { ok: false, message: `Verifikasi gagal untuk tahun ${year} (${missing.length} record tidak ditemukan). Migrasi DIHENTIKAN sebelum menghapus data lama — data lama masih utuh, aman dicoba lagi.` };
        }
      }
      // Tahap 3: baru sekarang hapus entri lama dari root flat, satu per satu.
      for (const [id] of oldFlatEntries) {
        await set(ref(rtdb, `gwg_data/shared/kontrol/${id}`), null);
      }
      return { ok: true, message: `Migrasi selesai: ${oldFlatEntries.length} record dipindahkan ke ${Object.keys(byYear).length} tahun (${Object.keys(byYear).sort().join(", ")}).` };
    } catch (e) {
      return { ok: false, message: `Migrasi gagal: ${e.message}. Data lama TIDAK dihapus (aman).` };
    }
  }, [user]);

  // Status antrean tulis offline — jumlah perubahan yang BELUM berhasil
  // dikirim ke Firebase (tersimpan aman di IndexedDB). Dipakai untuk
  // menampilkan "N perubahan menunggu sinkron" di header.
  const [pendingSync, setPendingSync] = useState(0);
  const flushingRef = useRef(false);
  // Waktu pengiriman sukses terakhir & titik "kemajuan" antrean — dipakai ikon
  // sinkronisasi untuk membedakan "sedang mengirim" dari "macet" (lihat
  // lib/syncStatus.js). Diperbarui paling sering 1x per 2 detik supaya
  // pengiriman ratusan record tidak memicu ratusan render.
  const [lastSendOk, setLastSendOk] = useState(null);
  const [sendProgressAt, setSendProgressAt] = useState(null);
  const progresDiPushRef = useRef(0);
  const catatProgres = useCallback((paksa) => {
    const t = Date.now();
    if (!paksa && t - progresDiPushRef.current < 2000) return;
    progresDiPushRef.current = t;
    setLastSendOk(t); setSendProgressAt(t);
  }, []);
  const penyalinLatarRef = useRef(null);
  const refreshPendingCount = useCallback(() => {
    penyalinLatarRef.current?.jadwalkan(); // antrean mungkin berubah → perbarui salinan runner
    queueCount().then(setPendingSync);
  }, []);

  // Kirim ulang SEMUA perubahan yang masih tertunda di antrean lokal, satu
  // per satu, secara berurutan (path yang sama hanya tersimpan sebagai versi
  // TERAKHIR — lihat queueWrite). Kalau satu path gagal (kemungkinan besar
  // masih offline), langsung berhenti — sisanya dicoba lagi di kesempatan
  // berikutnya (event 'online' berikutnya / retry berkala), supaya tidak
  // spam percobaan yang pasti gagal saat memang belum ada sinyal.
  const flushAgainRef = useRef(false);
  const flushStartRef = useRef(0);   // kapan flush yang sedang berjalan dimulai
  const flushGenRef = useRef(0);     // nomor generasi flush (untuk pengambilalihan)
  const flushRef = useRef(null);
  // Jumlah putaran kirim BERUNTUN yang berakhir macet — dipakai parameterKirim() untuk mengecilkan
  // jendela kirim & melonggarkan batas waktu di sinyal lemah. Reset oleh putaran bersih / pulih segera.
  const gagalBeruntunRef = useRef(0);
  const restRef = useRef(null);           // kirimViaRestCadangan (dipanggil dari flush tanpa menambah dependensi)
  const tersambungSejakRef = useRef(0);   // kapan .info/connected terakhir jadi true (umur koneksi)
  const pulihTerakhirRef = useRef(0);     // redam event jaringan yang datang tiap beberapa detik
  // path → JSON nilai terakhir yang diserahkan ke SDK (mungkin masih di buffer socket). Dipakai jalur REST
  // agar TIDAK menulis nilai baru lebih dulu lalu ditimpa nilai lama dari buffer SDK.
  const diSdkRef = useRef(new Map());
  const [sendError, setSendError] = useState(null); // { code, message, at } kendala kirim terakhir
  // Putus-sambung paksa koneksi Firebase (goOffline → goOnline). Tulisan yang
  // belum di-ACK TIDAK hilang: SDK menyimpannya & mengirim ulang saat tersambung.
  // Dipakai saat tulisan tak kunjung dibalas padahal socket dianggap tersambung
  // ("setengah mati" — sering terjadi saat HP berpindah/menggabung jalur
  // Wi-Fi & data seluler). Dibatasi 1x per 60 dtk supaya tidak berulang-ulang.
  const sambungUlangTerakhirRef = useRef(0);
  // Status socket Firebase menurut `.info/connected` (null = belum diketahui) dan
  // sejak kapan terputus — dipakai untuk (a) tidak menyetor tulisan ke SDK yang
  // sedang terputus (menumpuk duplikat) dan (b) memutuskan kapan mempercepat
  // reconnect. Diisi oleh efek `.info/connected` di bawah.
  const terhubungRef = useRef(null);
  const terbangRef = useRef(new Map()); // tulisan kena timeout yang masih di buffer SDK (lihat drainQueue)
  const terputusSejakRef = useRef(0);
  const sambungUlangFirebase = useCallback(async (minJeda = 30000) => {
    const t = Date.now();
    if (t - sambungUlangTerakhirRef.current < minJeda) { catatApp("putus-sambung dilewati (jeda", minJeda, "ms belum lewat)"); return false; }
    // Koneksi baru masih SINKRON ULANG (re-listen seluruh data di socket yang sama). Memutusnya sekarang
    // hanya mengulang unduhan dari nol → tulisan tak pernah sempat dibalas (badai sambung-ulang).
    if (tersambungSejakRef.current && t - tersambungSejakRef.current < UMUR_SAMBUNGAN_MIN_MS) {
      catatApp("putus-sambung ditunda: koneksi baru berumur", Math.round((t - tersambungSejakRef.current) / 1000), "dtk (masih sinkron ulang)");
      return false;
    }
    sambungUlangTerakhirRef.current = t;
    try {
      const { db: rtdb, goOffline, goOnline } = firebaseDB || {};
      if (!rtdb || !goOffline || !goOnline) return false;
      console.warn("Tulisan tak dibalas server — putus-sambung koneksi Firebase");
      catatApp("goOffline");
      goOffline(rtdb);
      await new Promise(r => setTimeout(r, 800));
      catatApp("goOnline");
      goOnline(rtdb);
      return true;
    } catch (e) { console.warn("Putus-sambung Firebase gagal:", e); return false; }
  }, []);
  // SDK Firebase TIDAK mencoba sambung tanpa jeda: tiap gagal jedanya ×1,3 (acak),
  // sampai MAKS 5 MENIT, dan tulisan baru hanya di-buffer — tidak mempercepat
  // sambung. Di sinyal lemah, jeda itu bisa membuat aplikasi terasa "mati" lama
  // padahal sinyal sudah pulih. Fungsi ini mereset jeda (goOffline/goOnline)
  // bila sudah terputus > 8 dtk — dibatasi 1x per 30 dtk supaya setiap upaya
  // sambung diberi waktu cukup dan baterai tidak boros.
  // `paksa` = jaringan baru saja kembali / layar baru dibuka / pengguna menekan "kirim sekarang":
  // lewati syarat "terputus > 8 dtk" & "layar terlihat", dan pakai jeda minimum pendek (5 dtk).
  // Tanpa `paksa`, jeda mengikuti lama terputus (jedaSambungMs): rapat di awal, renggang kalau
  // berjam-jam tanpa sinyal supaya baterai tidak terkuras.
  const dorongSambung = useCallback((paksa = false) => {
    if (terhubungRef.current !== false || !terputusSejakRef.current) return;
    const lama = Date.now() - terputusSejakRef.current;
    if (paksa !== true) {
      if (lama < 8000) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    }
    catatApp("dorong sambung: terputus", Math.round(lama / 1000), "dtk", paksa === true ? "(paksa)" : "");
    sambungUlangFirebase(paksa === true ? 20000 : jedaSambungMs(lama));   // 20 dtk: beri waktu upaya sambung sebelumnya
  }, [sambungUlangFirebase]);
  const flushWriteQueue = useCallback(async () => {
    if (!firebaseDB || !basePathRef.current) return;
    // Socket sedang terputus → JANGAN menyetor tulisan ke SDK sekarang (hanya
    // akan menggantung 25 dtk lalu menumpuk duplikat). Antrean aman di
    // IndexedDB; kirim dipicu otomatis saat `.info/connected` jadi true.
    if (terhubungRef.current === false) return;
    // Sedang mengirim → jangan tumpuk, tapi CATAT bahwa ada perubahan baru
    // supaya begitu putaran ini selesai langsung diproses (bukan menunggu
    // interval berikutnya). Kalau flush sebelumnya MENGGANTUNG (> 90 dtk),
    // ambil alih — tanpa ini satu await yang tak selesai mengunci antrean
    // sampai aplikasi di-refresh.
    // Putaran yang sah bisa selama batas waktu kirimnya (sampai 120 dtk) — jangan diambil alih sebelum itu.
    const putusan = keputusanFlush({ berjalan: flushingRef.current, mulai: flushStartRef.current, now: Date.now(), staleMs: parameterKirim(gagalBeruntunRef.current).timeoutMs + 30000 });
    if (putusan === "tunda") { flushAgainRef.current = true; return; }
    if (putusan === "ambil-alih") console.warn("Flush sebelumnya menggantung >90 dtk — diambil alih");
    const gen = ++flushGenRef.current;
    flushingRef.current = true;
    flushStartRef.current = Date.now();
    try {
      const { db: rtdb, ref, set, update } = firebaseDB;
      // Urutan kirim = urutan `ts` (waktu perubahan di-queue), bukan
      // alfabetis — penting untuk ketergantungan antar-koleksi (toko harus
      // sudah ada di server sebelum kontrol/penyesuaiannya). Lihat drainQueue.
      //
      // PERMISSION_DENIED bisa SEMENTARA (token login kedaluwarsa). Karena itu,
      // penolakan pertama pada putaran ini dicoba SEKALI LAGI setelah token
      // diperbarui, baru dianggap benar-benar ditolak.
      let tokenSudahDiperbarui = false;
      const kirim = async (path, value) => {
        const m = tandaUntuk(path);
        const tulis = () => m
          ? update(ref(rtdb, "gwg_data/shared"), { [path]: value === undefined ? null : value, [m]: WAKTU_SERVER })
          : set(ref(rtdb, `gwg_data/shared/${path}`), value);
        try {
          if (path.startsWith("tutupBuku")) TB("kirim ->", path, value === null ? "NULL(HAPUS)" : "ADA");
          const jsonNilai = JSON.stringify(value === undefined ? null : value);
          diSdkRef.current.set(path, jsonNilai);
          await tulis();
          if (diSdkRef.current.get(path) === jsonNilai) diSdkRef.current.delete(path);
          if (path.startsWith("tutupBuku")) TB("kirim OK", path);
          catatProgres();
        } catch (e) {
          diSdkRef.current.delete(path);
          if (path.startsWith("tutupBuku")) TB("kirim GAGAL", path, e?.code || "", e?.message || String(e));
          if (!isPermissionDenied(e) || tokenSudahDiperbarui) throw e;
          tokenSudahDiperbarui = true;
          try { await firebaseAuth?.auth?.currentUser?.getIdToken(true); } catch { throw e; }
          await tulis();
          catatProgres();
        }
      };
      do {
        flushAgainRef.current = false;
        // Sinyal lemah: makin sering gagal beruntun, jendela kirim makin kecil & batas waktu makin longgar.
        const { concurrency, timeoutMs } = parameterKirim(gagalBeruntunRef.current);
        const hasil = await drainQueue(kirim, {
          concurrency, timeoutMs,
          onLog: catatApp,
          onProgress: () => refreshPendingCount(),
          terbang: terbangRef.current,
          // SDK akhirnya membalas tulisan yang tadi kena timeout → antrean ikut berkurang.
          onLateOk: (e) => { catatApp("balasan TERLAMBAT diterima", e.path); catatProgres(true); setSendError(null); refreshPendingCount(); },
          // ✅ FIX: perubahan yang ditolak rules TIDAK lagi dibuang dari
          // antrean. Ia ditandai `denied` dan disimpan permanen di
          // IndexedDB sampai user memilih Kirim Ulang / Buang / Simpan
          // cadangan (lihat retryDenied/discardDenied/exportDenied).
          onDenied: (entry, message) => {
            console.error("Ditolak security rules (disimpan, tidak dibuang):", entry.path, message);
            setWriteDenied(prev => [...prev.filter(x => x.path !== entry.path), { path: entry.path, message, at: Date.now() }]);
          },
        });
        if (hasil.sent > 0) catatProgres(true);
        // Putaran berakhir macet (sebagian/seluruh tulisan tak dibalas) → kecilkan jendela berikutnya;
        // putaran bersih tanpa macet → kembali normal. Sebagian-berhasil TIDAK mereset: itu tanda sinyal
        // "setengah hidup" di mana rombongan besar masih akan macet lagi.
        if (hasil.stopped) { gagalBeruntunRef.current += 1; catatApp("putaran macet beruntun:", gagalBeruntunRef.current); }
        else if (hasil.sent > 0) gagalBeruntunRef.current = 0;
        if (hasil.stopped) {
          console.warn("Sinkron tertunda (kemungkinan masih offline):", hasil.error);
          setSendError({ code: hasil.error?.code || "", message: hasil.error?.message || String(hasil.error), at: Date.now() });
          catatApp("kirim berhenti:", hasil.error?.code || "", hasil.error?.message || String(hasil.error), "| terkirim:", hasil.sent, "| terbang:", hasil.terbang, "| terhubung(.info):", terhubungRef.current);
          if (isKirimTimeout(hasil.error)) aktifkanLogSDK(firebaseDB);
          // Tak dibalas server padahal dianggap tersambung → putus-sambung koneksi,
          // lalu coba lagi beberapa detik kemudian (tanpa menunggu interval).
          if (isKirimTimeout(hasil.error)) {
            // 1) Coba jalur HTTPS REST (tak ikut macet di socket yang sedang sinkron ulang). Berhasil → JANGAN putus-
            //    sambung (itu mengulang sinkron dari nol); cukup kirim sisanya sebentar lagi.
            // 2) Gagal → putus-sambung dengan jeda yang makin panjang (backoff) dan penjaga koneksi muda.
            const rest = restRef.current ? restRef.current("timeout") : Promise.resolve(0);
            rest.then((n) => {
              if (n > 0) { setTimeout(() => flushRef.current && flushRef.current(), 3000); return; }
              sambungUlangFirebase(jedaPutusSambungMs(gagalBeruntunRef.current)).then(ok => { if (ok) setTimeout(() => flushRef.current && flushRef.current(), 3000); });
            });
          }
          break; // coba lagi nanti begitu online/retry berikutnya
        }
        if (hasil.sent > 0 || hasil.denied > 0) setSendError(null);
      } while (flushAgainRef.current);
    } finally {
      if (flushGenRef.current === gen) flushingRef.current = false; // hanya generasi terbaru yang melepas kunci
      refreshPendingCount();
    }
  }, [refreshPendingCount, catatProgres, sambungUlangFirebase]);
  useEffect(() => { flushRef.current = flushWriteQueue; }, [flushWriteQueue]);

  // Jalur kirim CADANGAN lewat HTTPS REST (lihat lib/kirimRest.js). Mengembalikan jumlah entri terkirim.
  const kirimViaRestCadangan = useCallback(async (alasan) => {
    try {
      const dbUrl = FIREBASE_CONFIG?.databaseURL;
      const pengguna = firebaseAuth?.auth?.currentUser;
      if (!dbUrl || !pengguna) return 0;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
      const entries = (await queueGetAll()).filter(e => !e.denied);
      if (!entries.length) return 0;
      const hasil = await kirimEntriRest({
        entries, dbUrl, basePath: "gwg_data/shared",
        ambilToken: (paksa) => pengguna.getIdToken(!!paksa),
        boleh: (e) => { const di = diSdkRef.current.get(e.path); return di === undefined || di === JSON.stringify(e.value === undefined ? null : e.value); },
      });
      catatApp("REST cadangan (" + alasan + "): terkirim", hasil.terkirim.length, "| ditolak", hasil.ditolak, "| dilewati", hasil.dilewati, hasil.berhenti ? "| berhenti: " + hasil.berhenti : "");
      if (hasil.terkirim.length) { await queueRemoveManyIfSame(hasil.terkirim); catatProgres(true); setSendError(null); refreshPendingCount(); }
      return hasil.terkirim.length;
    } catch (e) { catatApp("REST cadangan gagal:", e?.message || String(e)); return 0; }
  }, [refreshPendingCount, catatProgres]);
  useEffect(() => { restRef.current = kirimViaRestCadangan; }, [kirimViaRestCadangan]);

  // Jaringan/layar baru pulih: reset penghitung gagal, lalu — kalau socket terputus — reset jeda
  // sambung SDK Firebase (yang bisa menunggu sampai 5 menit) agar langsung mencoba; kalau sudah
  // tersambung, langsung kirim antrean.
  const pulihSegera = useCallback((alasan) => {
    // Event jaringan bisa datang tiap beberapa detik (sinyal naik-turun): tanggapi sekali per 8 dtk.
    const t = Date.now();
    if (t - pulihTerakhirRef.current < 8000) return;
    pulihTerakhirRef.current = t;
    catatApp("pulih segera:", alasan);
    // Penghitung gagal TIDAK direset di sini: event jaringan yang beruntun akan terus menihilkan pelonggaran
    // batas waktu. Ia hanya direset oleh putaran yang benar-benar berhasil atau aksi manual.
    if (terhubungRef.current === false) { dorongSambung(true); if (restRef.current) restRef.current("socket putus"); }
    else flushWriteQueue();
  }, [dorongSambung, flushWriteQueue]);

  // Aksi manual "Kirim sekarang" dari indikator sinkron: lewati semua jeda. Bila socket tidak
  // tersambung, putus-sambung dulu & beri waktu; lalu kirim antrean. Aman diulang: tulisan bersifat
  // idempoten dan antrean tetap tersimpan di IndexedDB sampai benar-benar di-ACK server.
  const kirimSekarang = useCallback(async () => {
    catatApp("kirim sekarang (manual)");
    gagalBeruntunRef.current = 0;
    // Jalur HTTPS REST dulu: tidak bergantung pada socket yang mungkin sedang sibuk sinkron ulang.
    await kirimViaRestCadangan("manual");
    if (terhubungRef.current !== true) {
      await sambungUlangFirebase(3000);
      await new Promise(r => setTimeout(r, 4000));
    }
    await flushWriteQueue();
    refreshPendingCount();
  }, [sambungUlangFirebase, flushWriteQueue, refreshPendingCount, kirimViaRestCadangan]);

  // Rincian isi antrean (berapa hasil kontrol / data toko yang belum terkirim) — dibaca saat
  // diminta (ketuk indikator), bukan tiap detik, karena membaca seluruh isi antrean IndexedDB.
  const getRingkasAntrean = useCallback(async () => ringkasAntrean(await queueGetAll()), []);

  // Titik awal "kemajuan" saat antrean mulai terisi; dibersihkan saat kosong.
  useEffect(() => {
    if (pendingSync > 0) setSendProgressAt(p => p ?? Date.now());
    else setSendProgressAt(null);
  }, [pendingSync]);

  // Perubahan yang ditolak rules di sesi SEBELUMNYA tetap tampil di banner
  // begitu user login lagi (state writeDenied sendiri hanya di memori).
  useEffect(() => {
    if (!user) return;
    let batal = false;
    queueGetDenied().then(rows => {
      if (batal || !rows.length) return;
      setWriteDenied(prev => {
        const sudah = new Set(prev.map(x => x.path));
        return [...prev, ...rows.filter(r => !sudah.has(r.path)).map(r => ({ path: r.path, message: r.deniedMessage || "Permission denied", at: r.deniedAt || r.ts }))];
      });
    });
    return () => { batal = true; };
  }, [user]);

  // Kirim ulang semua perubahan yang ditolak (mis. setelah rules diperbaiki
  // atau Admin memberi izin), buang permanen, atau ekspor sebagai cadangan.
  const retryDenied = useCallback(async () => {
    const n = await queueRetryDenied();
    setWriteDenied([]);
    refreshPendingCount();
    flushWriteQueue();
    return n;
  }, [flushWriteQueue, refreshPendingCount]);
  const discardDenied = useCallback(async () => {
    const n = await queueDiscardDenied();
    setWriteDenied([]);
    return n;
  }, []);
  const exportDenied = useCallback(async () => queueGetDenied(), []);

  // Coba flush antrean: (1) begitu user login & Firebase siap — menyapu
  // sisa antrean dari sesi sebelumnya yang mungkin belum sempat terkirim;
  // (2) setiap kali koneksi kembali online; (3) berkala tiap 30 detik
  // sebagai jaring pengaman untuk kondisi sinyal naik-turun (lebih andal
  // daripada hanya mengandalkan event 'online' browser, yang di HP kadang
  // tidak selalu akurat mendeteksi koneksi data seluler yang lemah).
  useEffect(() => {
    if (!user || !firebaseDB) return;
    refreshPendingCount();
    mulaiDiagAwal(firebaseDB);
    flushWriteQueue();
    const onOnline = () => { catatApp("event browser: online"); pulihSegera("event online"); };
    const onOffline = () => catatApp("event browser: offline");
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    // Jaring pengaman tiap 10 dtk (dulu 30 dtk): murah — saat antrean kosong
    // cuma 1x baca IndexedDB lokal — tapi memangkas jeda pemulihan setelah
    // kegagalan sesaat (sinyal naik-turun) jadi sepertiganya.
    const interval = setInterval(() => { flushWriteQueue(); dorongSambung(); }, 10000);
    // Aplikasi kembali ke layar depan: kalau masih terputus, reset jeda sambung.
    const onVisible = () => { catatApp("visibilitas:", document.visibilityState); if (document.visibilityState === "visible") pulihSegera("layar aktif"); };
    document.addEventListener("visibilitychange", onVisible);
    // Di APK, status jaringan native (@capacitor/network) lebih cepat & akurat daripada event
    // 'online' WebView — begitu sinyal kembali, langsung dorong sambung & kirim.
    let netBatal = false, netHandle = null;
    try {
      Network.addListener("networkStatusChange", (st) => { if (st?.connected) pulihSegera("jaringan kembali"); })
        .then(h => { if (netBatal) h.remove(); else netHandle = h; })
        .catch(() => { /* tanpa pemicu ini, interval + event online tetap jalan */ });
    } catch { /* abaikan */ }
    // Minta penyimpanan PERSISTEN: tanpa ini browser boleh menghapus IndexedDB (termasuk antrean
    // hasil kontrol yang belum terkirim) saat memori penyimpanan HP menipis.
    try {
      navigator.storage?.persist?.().then(ok => catatApp("penyimpanan persisten:", ok)).catch(() => {});
    } catch { /* abaikan */ }
    // KIRIM SAAT APP TERTUTUP (APK): setiap antrean berubah, salinannya + kredensial ditulis ke penyimpanan
    // runner native (public/runners/sync-runner.js) yang mengirim berkala lewat REST Firebase (≥15 mnt,
    // diatur Android). Saat app dibuka lagi, entri yang sudah terkirim dihapus dari antrean lokal.
    const kredensialLatar = () => buatKredensial({
      apiKey: FIREBASE_CONFIG?.apiKey, databaseURL: FIREBASE_CONFIG?.databaseURL,
      refreshToken: firebaseAuth?.auth?.currentUser?.refreshToken, basePath: "gwg_data/shared",
    });
    const penyalin = buatPenyalinLatar({ ambilAntrean: queueGetAll, ambilKredensial: kredensialLatar });
    penyalinLatarRef.current = penyalin;
    const terimaHasilLatar = async () => {
      const hasil = await ambilHasilLatar();
      if (!hasil) return;
      const sudah = entriSudahTerkirim(hasil, await queueGetAll());
      if (sudah.length) { await queueRemoveManyIfSame(sudah); catatApp("latar belakang: sudah terkirim", sudah.length); refreshPendingCount(); }
    };
    let appBatal = false, appHandle = null;
    try {
      CapApp.addListener("appStateChange", async ({ isActive }) => {
        try {
          if (!isActive) await penyalin.salin(); // cadangan; salinan utama dibuat saat antrean berubah
          else await terimaHasilLatar();
        } catch { /* latar belakang hanya tambahan; antrean utama tetap aman */ }
      }).then(h => { if (appBatal) h.remove(); else appHandle = h; }).catch(() => {});
    } catch { /* abaikan */ }
    terimaHasilLatar().catch(() => {}).finally(penyalin.jadwalkan);
    // Begitu socket Firebase BENAR-BENAR tersambung lagi, langsung kirim —
    // event 'online' browser sering datang lebih dulu dari socket yang siap.
    let unsubConn = null;
    try {
      const { db: rtdb, ref, onValue } = firebaseDB;
      unsubConn = onValue(ref(rtdb, ".info/connected"), snap => {
        const t = snap.val() === true;
        catatApp(".info/connected =", t);
        terhubungRef.current = t;
        tersambungSejakRef.current = t ? Date.now() : 0;
        if (t) { terputusSejakRef.current = 0; flushWriteQueue(); }
        else if (!terputusSejakRef.current) terputusSejakRef.current = Date.now();
      });
    } catch { /* tanpa pemicu ini, interval tetap jalan */ }
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      netBatal = true; if (netHandle) netHandle.remove();
      appBatal = true; if (appHandle) appHandle.remove();
      penyalin.batal(); penyalinLatarRef.current = null;
      if (typeof unsubConn === "function") unsubConn();
      terhubungRef.current = null; terputusSejakRef.current = 0;
    };
  }, [user, flushWriteQueue, refreshPendingCount, dorongSambung, pulihSegera]);

  // Tulis HANYA path/record yang benar-benar berubah. Setiap perubahan
  // SELALU dicatat dulu ke antrean lokal durable (IndexedDB) — baru
  // kemudian dicoba dikirim ke Firebase. Kalau gagal/offline, perubahan
  // TETAP AMAN tersimpan di antrean dan otomatis dikirim ulang begitu
  // koneksi kembali, walau app sempat ditutup/HP mati di antaranya.
  const pushUpdates = useCallback((updates) => {
    const entries = Object.entries(updates).map(([path, value]) => [path, value === undefined ? null : value]);
    entries.forEach(([path, value]) => { if (path.startsWith("tutupBuku")) { TB("pushUpdates", path, value === null ? "NULL(HAPUS)" : "ADA"); if (value === null) TBT("pushUpdates NULL " + path); } });
    // Satu transaksi IndexedDB untuk semua path, DAN pengiriman baru dimulai
    // SETELAH antrean benar-benar tersimpan (bukan paralel dengan penyimpanan)
    // — supaya drainQueue pasti melihat entri yang baru masuk, tanpa harus
    // menunggu putaran interval berikutnya.
    queueWriteMany(entries).then((tersimpan) => {
      refreshPendingCount();
      // ✅ FIX: kalau IndexedDB tidak tersedia (mis. private mode), queueWrite
      // gagal dan antrean kosong → sebelumnya perubahan TIDAK PERNAH dikirim
      // ke Firebase sama sekali. Kirim langsung sebagai upaya terbaik.
      if (tersimpan.some(ok => !ok) && firebaseDB && basePathRef.current) {
        const { db: rtdb, ref, set } = firebaseDB;
        entries.forEach(([path, value], i) => {
          if (tersimpan[i]) return;
          set(ref(rtdb, `gwg_data/shared/${path}`), value).catch(e => {
            if (isPermissionDenied(e)) setWriteDenied(prev => [...prev, { path, message: e?.message || "Permission denied", at: Date.now() }]);
            else console.warn("Kirim langsung gagal (IndexedDB tidak tersedia):", path, e);
          });
        });
      }
      if (user && firebaseDB && basePathRef.current) { flushWriteQueue(); dorongSambung(); }
    });
  }, [user, flushWriteQueue, refreshPendingCount, dorongSambung]);

  // save() generik dipertahankan agar kode lama (stok update, import excel,
  // config bagi hasil) yang memanggil save(newDB) tetap berfungsi tanpa
  // diubah. Di balik layar, fungsi ini menghitung DIFF per-tabel terhadap
  // state sebelumnya dan hanya mengirim tabel yang berubah ke Firebase
  // (bukan seluruh database), serta menulis tabel sebagai MAP per-id
  // (bukan array besar) supaya update 1 toko = 1 path kecil, bukan 1 blob.
  const save = useCallback((newDBArg) => {
    setDB(prevDB => {
      // Bentuk fungsi: save(prev => next) — selalu memakai state TERBARU,
      // aman dipanggil tepat setelah addRecord/postJurnal di event yang sama.
      const newDBMentah = typeof newDBArg === "function" ? newDBArg(prevDB) : newDBArg;
      // HPP RAHASIA: hargaModal tidak boleh ikut tertulis ke produk/{id} (rules menolaknya) —
      // dipisah ke produkHpp/{id}. Lihat lib/hppRahasia.js.
      const { dbBersih: newDB, hppUpd } = bersihkanProdukHpp(prevDB, newDBMentah);
      const updates = { ...hppUpd };
      LIST_TABLES.forEach(key => {
        if (newDB[key] === prevDB[key]) return;
        if (key === "kontrol" || key === "jurnalUmum") {
          // ✅ FIX "GAGAL disimpan — tidak ada izin" pada import massal (mis.
          // Import Excel Kontrol): sebelumnya baris ini menulis SATU BLOB
          // berisi seluruh record 1 tahun langsung ke path `kontrol/{tahun}`
          // (atau null untuk hapus semua). Tapi rules Firebase HANYA memberi
          // .write satu level lebih dalam lagi, di `kontrol/{tahun}/{id}`
          // (sama untuk jurnalUmum) — menulis di level tahun (lebih dangkal
          // dari situ) SELALU ditolak PERMISSION_DENIED, walau akunnya
          // Admin/Manajer, karena izin di child tidak "naik" ke induknya.
          // Sekarang dipecah per record (per id) supaya path yang ditulis
          // persis cocok dengan path yang diberi izin oleh rules — dan HANYA
          // record yang benar-benar berubah/dihapus yang dikirim (bukan
          // seluruh tahun), sekalian lebih hemat bandwidth untuk import besar.
          const yearsIndexKey = key === "kontrol" ? "kontrolYearsIndex" : "jurnalYearsIndex";
          const byYearBaru = {};
          (newDB[key] || []).forEach(rec => {
            const y = kontrolYearOf(rec);
            (byYearBaru[y] = byYearBaru[y] || {})[rec.id] = rec;
          });
          const byYearLama = {};
          (prevDB[key] || []).forEach(rec => {
            const y = kontrolYearOf(rec);
            (byYearLama[y] = byYearLama[y] || {})[rec.id] = rec;
          });
          const touchedYears = new Set([...Object.keys(byYearBaru), ...Object.keys(byYearLama)]);
          touchedYears.forEach(y => {
            const idsBaru = byYearBaru[y] || {};
            const idsLama = byYearLama[y] || {};
            const allIds = new Set([...Object.keys(idsBaru), ...Object.keys(idsLama)]);
            allIds.forEach(id => {
              if (idsBaru[id] === idsLama[id]) return; // record ini tidak berubah, skip
              updates[`${key}/${y}/${id}`] = idsBaru[id] || null; // null = record ini dihapus
              if (idsBaru[id]) markLocalWrite(key, id);
            });
            if (Object.keys(idsBaru).length > 0) Object.assign(updates, indexTahunUpd(yearsIndexKey, y));
          });
          return;
        }
        // ✅ FIX pencegahan (audit lanjutan, kasus sama dengan
        // kontrol/jurnalUmum/saldoAkunBulanan di atas): SEBAGIAN tabel di
        // LIST_TABLES ("kasTransaksi", "asetAmortisasi", "stockOpname",
        // "hutangPiutang", "penyesuaian", "penjualanLuar", "penarikanToko",
        // "gudangTransaksi", "pengguna") rules-nya HANYA memberi .write di
        // level `{table}/{id}`, TIDAK di root tabelnya — jadi menulis blob
        // `updates[key] = arrToMap(...)` ke root tabel (perilaku lama) akan
        // ditolak PERMISSION_DENIED untuk tabel-tabel itu kalau suatu saat
        // ada kode yang memanggil save() generik ini dengan tabel tsb
        // berubah (saat ini belum ada — semua mutasinya lewat addRecord/
        // updateRecord/deleteRecord yang sudah benar — tapi ini jadi jebakan
        // laten kalau ada fitur baru nanti yang pakai save()). Tabel yang
        // root-nya MEMANG diizinkan blob (wilayah/rute/produk/toko/
        // distribusiLog/tutupBuku) tetap aman ditulis per-record juga,
        // karena izin di root otomatis mengalir ke child-nya. Jadi: tulis
        // SEMUA tabel di sini per-record ke `{table}/{id}` — selalu cocok
        // dengan level permission tersempit yang mungkin berlaku, dan
        // sekalian lebih hemat bandwidth (hanya record yang berubah yang
        // dikirim).
        const lamaMap = {};
        (prevDB[key] || []).forEach(rec => { lamaMap[rec.id] = rec; });
        const baruMap = {};
        (newDB[key] || []).forEach(rec => { baruMap[rec.id] = rec; });
        const semuaId = new Set([...Object.keys(lamaMap), ...Object.keys(baruMap)]);
        semuaId.forEach(id => {
          if (baruMap[id] === lamaMap[id]) return; // record ini tidak berubah, skip
          updates[`${key}/${id}`] = baruMap[id] || null; // null = record ini dihapus
          if (baruMap[id]) markLocalWrite(key, id);
        });
      });
      if (newDB.stokAwal !== prevDB.stokAwal) updates.stokAwal = newDB.stokAwal || {};
      if (newDB.bagiHasilConfig !== prevDB.bagiHasilConfig) updates.bagiHasilConfig = newDB.bagiHasilConfig ?? null;
      if (newDB.daftarAkun !== prevDB.daftarAkun) updates.daftarAkun = newDB.daftarAkun || {};
      // ✅ FIX "GAGAL disimpan — tidak ada izin" saat Tutup Buku: "saldoAkunBulanan"
      // TIDAK ditulis sebagai satu blob di root — rules Firebase HANYA memberi
      // .write di level saldoAkunBulanan/{bulan}/{kode} (2 level lebih dalam),
      // bukan di saldoAkunBulanan atau saldoAkunBulanan/{bulan}. Menulis blob
      // utuh ke path yang lebih dangkal dari itu SELALU ditolak PERMISSION_DENIED
      // walau akunnya Admin/Manajer, karena Firebase tidak "menaikkan" izin dari
      // child ke ancestor-nya. Sekarang dipecah per bulan/kode (pola sama dengan
      // kontrol/jurnalUmum di atas) supaya path yang ditulis persis cocok dengan
      // path yang diberi izin oleh rules.
      if (newDB.saldoAkunBulanan !== prevDB.saldoAkunBulanan) {
        const saldoBaru = newDB.saldoAkunBulanan || {};
        const saldoLama = prevDB.saldoAkunBulanan || {};
        const touchedBulan = new Set([...Object.keys(saldoBaru), ...Object.keys(saldoLama)]);
        touchedBulan.forEach(bulan => {
          if (saldoBaru[bulan] === saldoLama[bulan]) return; // bulan ini tidak berubah, skip
          if (!saldoBaru[bulan]) {
            // Bulan ini dihapus seluruhnya (mis. saat "Buka Kunci" periode) —
            // hapus tiap akun SATU-SATU (`saldoAkunBulanan/{bulan}/{kode}` =
            // null), BUKAN sekaligus di level bulan — rules hanya beri .write
            // di level {bulan}/{kode}, sama seperti alasan di atas.
            Object.keys(saldoLama[bulan] || {}).forEach(kode => {
              updates[`saldoAkunBulanan/${bulan}/${kode}`] = null;
            });
            return;
          }
          Object.entries(saldoBaru[bulan]).forEach(([kode, val]) => {
            if (saldoLama[bulan]?.[kode] !== val) updates[`saldoAkunBulanan/${bulan}/${kode}`] = val;
          });
        });
      }
      if (Object.keys(updates).some(k => k.startsWith("tutupBuku"))) { TB("save() menyentuh tutupBuku:", JSON.stringify(Object.keys(updates).filter(k => k.startsWith("tutupBuku")))); TBT("save() tutupBuku"); }
      if (Object.keys(updates).length) pushUpdates(updates);
      saveLocalDB(newDB);
      return newDB;
    });
  }, [pushUpdates, markLocalWrite]);
  // HANYA mengirim 1 record (path "table/id"), bukan seluruh tabel —
  // jauh lebih hemat bandwidth saat toko sudah ribuan & kontrol terus bertambah.
  // Untuk tabel "kontrol" khusus, path ditulis sebagai "kontrol/{tahun}/{id}"
  // (partisi tahun) alih-alih "kontrol/{id}".
  const addRecord = useCallback((table, recordMentah) => {
    // HPP RAHASIA: hargaModal produk disimpan terpisah di produkHpp/{id}.
    const { record, hpp: hppBaru } = table === "produk" ? pisahRecordProduk(recordMentah) : { record: recordMentah, hpp: undefined };
    if (table === "tutupBuku") TB("addRecord tutupBuku", record?.id);
    // ✅ Tandai key ini "baru saja ditulis sendiri" SEBELUM push ke Firebase,
    // supaya begitu echo-nya sampai lewat listener (bisa dalam hitungan
    // milidetik di jaringan cepat), sudah langsung dikenali dan diabaikan
    // oleh markSyncActivity — secepat apa pun admin input berturut-turut.
    markLocalWrite(table, record.id);
    setDB(prevDB => {
      const nextArr = [...(prevDB[table]||[]), record];
      const next = { ...prevDB, [table]: nextArr, ...(hppBaru !== undefined ? { produkHpp: { ...(prevDB.produkHpp||{}), [record.id]: hppBaru } } : {}) };
      saveLocalDB(next);
      if (table === "kontrol" || table === "jurnalUmum") {
        const y = kontrolYearOf(record);
        const yearsIndexKey = table === "kontrol" ? "kontrolYearsIndex" : "jurnalYearsIndex";
        pushUpdates({ [`${table}/${y}/${record.id}`]: record, ...indexTahunUpd(yearsIndexKey, y) });
      } else {
        pushUpdates({ [`${table}/${record.id}`]: record, ...(hppBaru !== undefined ? { [`produkHpp/${record.id}`]: hppBaru } : {}) });
      }
      return next;
    });
  }, [pushUpdates, markLocalWrite]);

  const updateRecord = useCallback((table, id, updatedMentah) => {
    // HPP RAHASIA: hargaModal produk tidak ikut ke produk/{id}; disimpan di produkHpp/{id}.
    let updated = updatedMentah, hppBaru;
    if (table === "produk" && updatedMentah && "hargaModal" in updatedMentah) {
      const pecah = pisahRecordProduk(updatedMentah);
      updated = pecah.record; hppBaru = pecah.hpp;
    }
    markLocalWrite(table, id);
    setDB(prevDB => {
      let oldRecord = null, mergedRecord = null;
      const nextArr = (prevDB[table]||[]).map(r => {
        if (r.id !== id) return r;
        oldRecord = r;
        mergedRecord = table === "produk" ? polosProduk({ ...r, ...updated }) : { ...r, ...updated };
        return mergedRecord;
      });
      // Data lama (belum termigrasi): hargaModal masih menempel di record produk. Karena record
      // ditulis ulang tanpa field itu, pindahkan nilainya ke produkHpp supaya tidak hilang.
      const hppTurunan = table !== "produk" ? undefined
        : (hppBaru !== undefined ? hppBaru
          : (oldRecord && oldRecord.hargaModal !== undefined && prevDB.produkHpp?.[id] === undefined ? (Number(oldRecord.hargaModal) || 0) : undefined));
      const next = { ...prevDB, [table]: nextArr, ...(hppTurunan !== undefined ? { produkHpp: { ...(prevDB.produkHpp||{}), [id]: hppTurunan } } : {}) };
      saveLocalDB(next);
      if (mergedRecord) {
        if (table === "kontrol" || table === "jurnalUmum") {
          const oldYear = kontrolYearOf(oldRecord);
          const newYear = kontrolYearOf(mergedRecord);
          const yearsIndexKey = table === "kontrol" ? "kontrolYearsIndex" : "jurnalYearsIndex";
          if (oldYear !== newYear) {
            // Tanggal record diedit lintas-tahun: pindahkan node-nya. Ini
            // tetap menulis SELURUH record (bukan per-field) karena memang
            // operasinya "pindah path", bukan sekadar ubah beberapa field —
            // kasusnya juga jarang (ganti tanggal sampai lintas tahun).
            pushUpdates({
              [`${table}/${oldYear}/${id}`]: null,
              [`${table}/${newYear}/${id}`]: mergedRecord,
              ...indexTahunUpd(yearsIndexKey, newYear),
            });
          } else {
            // ✅ FIX RISIKO TABRAKAN EDIT BERSAMAAN: dulu baris ini menulis
            // SELURUH `mergedRecord` (hasil gabungan field baru DENGAN
            // snapshot lokal lama) ke satu path. Untuk record kontrol —
            // yang field-nya bisa diubah dari 2 "aktor" berbeda hampir
            // bersamaan (mis. Sales mengedit kuantitas terjual dari HP-nya
            // sementara Admin menyetujui/menolak entri yang sama dari HP
            // lain, keduanya sempat offline) — siapa pun yang SINKRON
            // PALING AKHIR akan menimpa path itu dengan snapshotnya sendiri
            // yang sudah basi, sehingga perubahan pihak lain yang sudah
            // lebih dulu tersimpan di Firebase ikut hilang tanpa pesan
            // error apa pun. Sekarang tiap FIELD yang benar-benar berubah
            // (`updated`, bukan seluruh `mergedRecord`) ditulis sebagai
            // path terpisah `${table}/${year}/${id}/${field}` — supaya dua
            // tulisan yang menyentuh field BERBEDA pada record yang sama
            // tidak lagi saling menimpa, sama seperti pola yang sudah
            // dipakai untuk "toko" di bawah (alasan asalnya beda — rules
            // Sales — tapi manfaat anti-tabrakannya sama).
            const fieldUpdates = {};
            Object.keys(updated).forEach(field => {
              fieldUpdates[`${table}/${newYear}/${id}/${field}`] = updated[field] === undefined ? null : updated[field];
            });
            pushUpdates(fieldUpdates);
          }
        } else if (table === "toko" || table === "penyesuaian" || table === "penjualanLuar") {
          // ✅ FIX: Firebase Rules mendefinisikan izin Sales HANYA di level
          // `toko/$tokoId/$field` (per field: status/produkIds/stok_*/
          // produk_*) — TIDAK ADA rule Sales di level `toko/$tokoId` atau di
          // level `toko` (ancestor-nya, yang cuma izinkan Admin/Manajer).
          // Sebelumnya baris ini menulis SATU set() raksasa ke path
          // `toko/{id}` berisi SELURUH record gabungan — karena tidak ada
          // rule PERSIS di path itu, Firebase mundur ke rule ancestor
          // terdekat ("toko"), yang TIDAK mengizinkan Sales sama sekali.
          // Akibatnya SETIAP tulisan ke toko oleh akun Sales selalu ditolak
          // Firebase ("tidak ada izin"), walau field yang ditulis sebenarnya
          // ada di daftar yang diizinkan untuk Sales — termasuk Tarik Toko,
          // sinkronisasi ceklis produk & stok dari Penyesuaian Stok, dan
          // hitung ulang stok otomatis. Sekarang setiap field dikirim
          // sebagai path terpisah (`toko/{id}/{field}`), persis granularitas
          // yang diasumsikan rules — supaya field yang diizinkan untuk Sales
          // benar-benar bisa tersimpan, sekaligus tetap menolak field yang
          // memang di luar wewenang Sales (mis. nama, ruteId, statusHistory).
          // "penyesuaian" ikut dipindah ke pola ini juga (bukan karena
          // masalah rules seperti "toko", tapi karena tabel ini juga rawan
          // ditulis dari 2 aktor berbeda hampir bersamaan — Sales mengajukan,
          // Admin menyetujui/menolak — lihat catatan tabrakan edit di atas.
          const fieldUpdates = {};
          Object.keys(updated).forEach(field => {
            fieldUpdates[`${table}/${id}/${field}`] = updated[field] === undefined ? null : updated[field];
          });
          pushUpdates(fieldUpdates);
        } else {
          pushUpdates({ [`${table}/${id}`]: mergedRecord, ...(hppTurunan !== undefined ? { [`produkHpp/${id}`]: hppTurunan } : {}) });
        }
      }
      return next;
    });
  }, [pushUpdates, markLocalWrite]);


  const deleteRecord = useCallback((table, id) => {
    if (table === "tutupBuku") { TB("deleteRecord tutupBuku", id); TBT("deleteRecord tutupBuku " + id); }
    markLocalWrite(table, id);
    if (table === "produk") pushUpdates({ [`produkHpp/${id}`]: null }); // HPP RAHASIA: ikut hapus HPP-nya
    setDB(prevDB => {
      const targetRecord = (table === "kontrol" || table === "jurnalUmum") ? (prevDB[table]||[]).find(r => r.id === id) : null;
      const nextArr = (prevDB[table]||[]).filter(r => r.id !== id);
      const next = { ...prevDB, [table]: nextArr, ...(table === "produk" && prevDB.produkHpp && id in prevDB.produkHpp
        ? { produkHpp: Object.fromEntries(Object.entries(prevDB.produkHpp).filter(([k]) => k !== id)) } : {}) };
      saveLocalDB(next);
      // Jika menghapus pengguna, tandai emailnya di blacklist agar tidak
      // auto-register ulang ketika pengguna tersebut refresh browser.
      // KECUALI untuk email Super Admin — akun ini TIDAK BOLEH pernah masuk
      // blacklist, walau baris yang dihapus cuma duplikat lama. Tanpa
      // pengecualian ini, membersihkan baris duplikat Super Admin bisa
      // tanpa sengaja memblokir akun Super Admin asli selamanya dari
      // auto-register (bug: "data hilang, tidak bisa akses reset database").
      if (table === "pengguna") {
        const deletedUser = (prevDB[table]||[]).find(r => r.id === id);
        if (deletedUser?.email && !isSuperAdminEmail(deletedUser.email)) {
          const emailKey = encodeEmailKey(deletedUser.email);
          // Tulis langsung ke path khusus di luar shared (bukan lewat pushUpdates)
          if (firebaseDB && basePathRef.current) {
            const { db: rtdb, ref: fbRef, set } = firebaseDB;
            set(fbRef(rtdb, `gwg_data/shared/deletedUsers/${emailKey}`), true).catch(console.warn);
            // Update ref lokal segera agar cek langsung efektif
            deletedUsersRef.current = { ...deletedUsersRef.current, [emailKey]: true };
          }
          // Simpan juga di localStorage sebagai fallback offline
          try {
            const localDeleted = JSON.parse(localStorage.getItem("gwg_deletedUsers") || "{}");
            localDeleted[emailKey] = true;
            localStorage.setItem("gwg_deletedUsers", JSON.stringify(localDeleted));
          } catch {}
        }
      }
      if ((table === "kontrol" || table === "jurnalUmum") && targetRecord) {
        pushUpdates({ [`${table}/${kontrolYearOf(targetRecord)}/${id}`]: null });
      } else {
        pushUpdates({ [`${table}/${id}`]: null }); // null = hapus path ini saja di Firebase
      }
      return next;
    });
  }, [pushUpdates, markLocalWrite]);

  // Pindahkan baris pengguna ke ID yang BENAR ("U_" + kunci email). Security
  // rules mencari role pengguna lewat ID itu; baris berID acak (dibuat lewat
  // form Tambah Pengguna versi lama) tidak pernah ditemukan → akun tsb tidak
  // punya akses server sama sekali. Sengaja BUKAN lewat deleteRecord() karena
  // itu memasukkan email ke daftar blokir (deletedUsers). Ditulis langsung &
  // berurutan: baris baru dulu, baru baris lama dihapus.
  const pindahIdPengguna = useCallback(async (idLama, barisBaru) => {
    if (!firebaseDB || !basePathRef.current) {
      return { ok: false, message: "Belum terhubung ke server. Coba lagi saat online." };
    }
    const { db: rtdb, ref, set } = firebaseDB;
    try {
      await set(ref(rtdb, `gwg_data/shared/pengguna/${barisBaru.id}`), barisBaru);
      if (idLama && idLama !== barisBaru.id) {
        await set(ref(rtdb, `gwg_data/shared/pengguna/${idLama}`), null);
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, message: e?.message || String(e) };
    }
  }, []);

  const updateStokToko = useCallback((tokoId, produkId, jumlah) => {
    markLocalWrite("toko", tokoId);
    setDB(prevDB => {
      let mergedRecord = null;
      const nextArr = prevDB.toko.map(t => {
        if (t.id !== tokoId) return t;
        mergedRecord = { ...t, [`stok_${produkId}`]: jumlah };
        return mergedRecord;
      });
      const next = { ...prevDB, toko: nextArr };
      saveLocalDB(next);
      if (mergedRecord) pushUpdates({ [`toko/${tokoId}`]: mergedRecord });
      return next;
    });
  }, [pushUpdates, markLocalWrite]);


  // ───────────────────────────────────────────────────────────────────────
  // BACKUP OTOMATIS & MANUAL
  // Tujuannya: kalaupun suatu saat ada kesalahan deploy/import/reset lagi,
  // selalu ada salinan yang bisa dipulihkan. Backup disimpan dengan KEY =
  // tanggal (YYYY-MM-DD), jadi backup di hari yang sama akan menimpa backup
  // hari itu saja (tidak menumpuk tanpa batas), dan backup lebih tua dari
  // MAX_BACKUPS hari otomatis dibersihkan.
  // ───────────────────────────────────────────────────────────────────────
  // Diturunkan dari 30 → 10 → 5 hari. Backup adalah SALINAN PENUH seluruh
  // database (termasuk tabel "kontrol" yang akan terus membesar selama
  // bertahun-tahun), jadi menyimpan banyak salinan penuh sekaligus adalah
  // pengguna kuota storage gratis Firebase (1GB) paling boros — bisa habis
  // jauh sebelum data penjualan asli sendiri mendekati batas itu. 5 hari
  // masih cukup untuk jaga-jaga kalau ada kesalahan input/impor yang baru
  // ketahuan beberapa hari kemudian, dan mengurangi separuh pengganda
  // ukuran backup (lihat catatan di backupNow() soal jurnalUmum).
  const MAX_BACKUPS = 2;
  const HARIAN_TERMASUK_JURNAL = true;

  // Objek API Firebase minimal untuk modul lib/backupRestore.js.
  const fbApi = () => {
    const { db: rtdb, ref, set, get, update } = firebaseDB;
    // Daftar NAMA kunci anak tanpa mengunduh isinya (REST ?shallow=true).
    // Dipakai untuk memangkas backup lama tanpa mengunduh semua snapshot.
    // Gagal/tidak tersedia → null, pemanggil jatuh ke get() biasa.
    const shallowKeys = async (p) => {
      try {
        const base = FIREBASE_CONFIG?.databaseURL;
        const token = await firebaseAuth?.auth?.currentUser?.getIdToken();
        if (!base || !token) return null;
        const r = await fetch(`${base.replace(/\/$/, "")}/${p}.json?shallow=true&auth=${encodeURIComponent(token)}`);
        if (!r.ok) return null;
        const j = await r.json();
        return j && typeof j === "object" ? Object.keys(j) : [];
      } catch { return null; }
    };
    return { rtdb, ref, set, get, update, shallowKeys };
  };

  // ✅ FIX (audit): snapshot cloud sekarang diambil dari SERVER, bukan dari
  // state React. Sebelumnya snapshot dibuat dari `db` di memori — yang bisa
  // PARSIAL (tabel besar dianggap "selesai dimuat" setelah jeda 900 ms) dan
  // hanya berisi tahun kontrol yang sedang live, lalu MENIMPA backup hari itu.
  // Sekarang: semua tahun kontrol, dan kalau satu pembacaan gagal seluruh
  // backup dibatalkan (tidak pernah menulis backup parsial).
  //
  // SEMUA jenis backup (harian, manual, pengaman reset/restore, ekspor penuh)
  // kini menyertakan jurnalUmum. Sebelumnya jurnal dikecualikan dari backup
  // harian demi kuota RTDB; tapi jurnal adalah data akuntansi yang TIDAK bisa
  // dibangun ulang dari data lain. Pemangkasan backup lama sekarang tidak lagi
  // mengunduh semua snapshot (lihat shallowKeys), jadi biayanya hanya storage
  // (~MAX_BACKUPS × ukuran database). Kalau suatu saat database sudah besar,
  // ubah HARIAN_TERMASUK_JURNAL ke false.
  const backupNow = useCallback(async (dbToBackup, { reason = "manual", termasukJurnal, sufiks } = {}) => {
    const nowIso = new Date().toISOString();
    const dateKey = nowIso.slice(0, 10); // YYYY-MM-DD
    let key = sufiks ? `${dateKey}-${sufiks}` : dateKey;
    const sertakanJurnal = termasukJurnal ?? (reason === "auto-harian" ? HARIAN_TERMASUK_JURNAL : true);

    if (user && firebaseDB && basePathRef.current) {
      // Backup yang sudah lengkap dikunci Rules (tidak bisa ditimpa).
      if (reason === "auto-harian") {
        try {
          const { db: rtdb, ref, get } = firebaseDB;
          if ((await get(ref(rtdb, `gwg_data/_backups/${key}/ts`))).val()) return { snapshot: null, cloudOk: true, cloudError: null };
        } catch { /* lanjut; kegagalan akan dilaporkan di bawah */ }
      } else {
        key = `${dateKey}-${nowIso.slice(11, 19).replace(/:/g, "")}-${sufiks || "manual"}`;
      }
      let data;
      try {
        data = await ambilSnapshotServer(fbApi(), { termasukJurnal: sertakanJurnal });
      } catch (e) {
        return { snapshot: null, cloudOk: false, cloudError: `Gagal membaca data dari server: ${e?.message || e}` };
      }
      if (reason === "auto-harian" && snapshotKosong(data)) {
        return { snapshot: null, cloudOk: false, cloudError: "Database masih kosong — backup dilewati." };
      }
      const snapshot = { ts: nowIso, reason, versi: 2, data, jurnalUmumDikecualikan: !sertakanJurnal };
      try {
        await simpanBackupCloud(fbApi(), snapshot, key, MAX_BACKUPS);
        return { snapshot, cloudOk: true, cloudError: null };
      } catch (e) {
        console.warn("Backup ke cloud gagal:", e);
        return { snapshot, cloudOk: false, cloudError: e?.message || String(e) };
      }
    }

    // Mode lokal / belum login: salinan lokal dari state, seperti sebelumnya.
    const { jurnalUmum: _jurnalUmum, ...dbRingkas } = dbToBackup || {};
    const snapshot = { ts: nowIso, reason, data: sertakanJurnal ? (dbToBackup || {}) : dbRingkas, jurnalUmumDikecualikan: !sertakanJurnal };
    try { localStorage.setItem(`gwg_backup_${key}`, JSON.stringify(snapshot)); } catch (e) { console.warn("Backup lokal gagal (kuota?):", e?.name || e); }
    return {
      snapshot, cloudOk: false,
      cloudError: !user ? "Belum login — backup cloud butuh akun Google aktif." : "Firebase belum aktif (aplikasi berjalan di Mode Lokal).",
    };
  }, [user]);

  // Ekspor penuh untuk diunduh sebagai file: semua tahun kontrol + jurnalUmum,
  // langsung dari server.
  const eksporPenuh = useCallback(async () => {
    if (!(user && firebaseDB && basePathRef.current)) return { ok: false, message: "Butuh login dan koneksi ke server." };
    try {
      const data = await ambilSnapshotServer(fbApi(), { termasukJurnal: true });
      return { ok: true, snapshot: { ts: new Date().toISOString(), reason: "ekspor-penuh", versi: 2, data, jurnalUmumDikecualikan: false } };
    } catch (e) {
      return { ok: false, message: e?.message || String(e) };
    }
  }, [user]);

  const syncError = useMemo(() => {
    const email = (user?.email || "").toLowerCase();
    const daftar = db.pengguna || [];
    const me = daftar.find(p => p.id === "U_" + encodeEmailKey(email));
    return pilihGalat(galatBaca, {
      role: daftar.length ? (me?.role || "Viewer") : null,
      superAdmin: isSuperAdminEmail(email),
    });
  }, [galatBaca, user, db.pengguna]);

  // Auto-backup 1x per hari per perangkat — hanya Admin/Manajer (yang boleh
  // menulis _backups). Snapshot diambil dari server sehingga tidak bergantung
  // pada state yang mungkin belum selesai dimuat. Penanda "sudah backup hari
  // ini" baru ditulis SETELAH sukses (sebelumnya ditulis sebelum hasil
  // diketahui, jadi kegagalan tidak pernah dicoba ulang di hari yang sama).
  const autoBackupBerjalanRef = useRef(false);
  const bolehBackupCloud = useMemo(() => {
    if (!user?.email) return false;
    const me = (db.pengguna || []).find(p => p.id === "U_" + encodeEmailKey(user.email.toLowerCase()));
    return me?.role === "Admin" || me?.role === "Manajer";
  }, [user, db.pengguna]);

  // ── HPP RAHASIA ──────────────────────────────────────────────────────────
  // produkHpp/{produkId} = Harga Modal/HPP. Rules v25: hanya Admin/Manajer yang boleh
  // membaca/menulisnya, jadi listener-nya HANYA dipasang untuk kedua role itu (Sales tidak
  // pernah mencoba membaca → tidak ada error izin, dan HPP tidak pernah sampai ke perangkatnya).
  const [hppSiap, setHppSiap] = useState(false);
  useEffect(() => {
    if (!user || !firebaseDB || !bolehBackupCloud) { setHppSiap(false); return undefined; }
    const { db: rtdb, ref, onValue, off } = firebaseDB;
    const r = ref(rtdb, "gwg_data/shared/produkHpp");
    onValue(r, snap => {
      const val = snap.val() || {};
      setDB(prev => { const next = { ...prev, produkHpp: val }; saveLocalDB(next); return next; });
      setHppSiap(true);
    }, (err) => { console.warn("Membaca produkHpp gagal:", err?.message || err); });
    return () => { off(r); };
  }, [user, bolehBackupCloud]);

  // HPP tidak boleh tertinggal di HP bersama: hapus salinan lokal saat keluar / ganti akun, dan saat
  // akun yang masuk ternyata tidak berhak. Antrean kirim tidak disentuh.
  const hapusHppLokal = useCallback(() => {
    setDB(prev => {
      if (!prev.produkHpp || !Object.keys(prev.produkHpp).length) return prev;
      const next = { ...prev, produkHpp: {} };
      saveLocalDB(next);
      flushLocalDBNow();
      return next;
    });
  }, []);
  const uidSebelumRef = useRef(null);
  useEffect(() => {
    const uid = user?.uid || null;
    if (uidSebelumRef.current && uidSebelumRef.current !== uid) hapusHppLokal();
    uidSebelumRef.current = uid;
  }, [user, hapusHppLokal]);
  useEffect(() => {
    if (user && cloudLoaded && !bolehBackupCloud) hapusHppLokal();
  }, [user, cloudLoaded, bolehBackupCloud, db.produkHpp, hapusHppLokal]);

  // Migrasi SEKALI (idempoten): data lama menyimpan hargaModal di produk/{id} yang bisa dibaca
  // Sales. Pindahkan ke produkHpp/{id} dan hapus dari produk/{id} dalam SATU multi-path update
  // (atomik di server). Dijalankan oleh Admin/Manajer pertama yang membuka versi ini.
  const migrasiHppRef = useRef(false);
  useEffect(() => {
    if (!hppSiap || !cloudLoaded || migrasiHppRef.current) return;
    const produkServer = remoteRef.current.produk;
    if (!produkServer) return;
    migrasiHppRef.current = true;
    const upd = bangunMigrasiHpp(produkServer, db.produkHpp);
    if (Object.keys(upd).length) { catatApp("migrasi HPP rahasia:", Object.keys(upd).length, "path"); pushUpdates(upd); }
  }, [hppSiap, cloudLoaded, db.produk, db.produkHpp, pushUpdates]);
  useEffect(() => {
    if (!cloudLoaded || !bolehBackupCloud || autoBackupBerjalanRef.current) return;
    // Matikan darurat: localStorage "gwg.autoBackup" = "0".
    try { if (localStorage.getItem("gwg.autoBackup") === "0") return; } catch { return; }
    let today;
    try {
      today = tglLokal();
      if (localStorage.getItem("gwg_last_autobackup") === today) return;
    } catch { return; }
    // Backup baru berjalan setelah aplikasi tenang: tunggu 60 dtk, layar terlihat,
    // dan antrean kirim kosong (maks 5 percobaan). Backup dipotong-potong
    // (lihat simpanBackupCloud) agar input pengguna tidak tertahan.
    autoBackupBerjalanRef.current = true;
    let batal = false;
    (async () => {
      try {
        for (let i = 0; i < 5 && !batal; i++) {
          await new Promise(r => setTimeout(r, 60000));
          if (batal) return;
          if (typeof document !== "undefined" && document.visibilityState !== "visible") continue;
          if ((await queueCount()) > 0) continue;
          const r = await backupNow(null, { reason: "auto-harian" });
          if (r?.cloudOk) { try { localStorage.setItem("gwg_last_autobackup", today); } catch {} }
          return;
        }
      } finally { if (!batal) autoBackupBerjalanRef.current = false; }
    })();
    return () => { batal = true; autoBackupBerjalanRef.current = false; };
  }, [cloudLoaded, bolehBackupCloud, backupNow]);

  // Daftar backup yang tersedia di cloud, untuk ditampilkan di menu Admin.
  // Hanya METADATA (tanpa isi data) — lihat daftarBackupMeta. Melempar error bila gagal
  // supaya UI tidak salah menampilkan "belum ada backup".
  const listBackups = useCallback(async () => {
    if (!firebaseDB) return [];
    return daftarBackupMeta(fbApi());
  }, []);

  // Isi satu backup (per tabel) — dipanggil hanya saat unduh file / pulihkan.
  const muatIsiBackup = useCallback(async (key, opsi) => {
    if (!firebaseDB) throw new Error("Firebase belum aktif");
    return ambilIsiBackup(fbApi(), key, opsi);
  }, []);

  // Restore dari satu snapshot backup. Semua penulisan PER RECORD (lihat
  // lib/backupRestore.js) sesuai level izin di security rules — versi lama
  // menulis di root `kontrol`/`jurnalUmum` dan level {tahun}, yang selalu
  // ditolak, sehingga data kontrol tidak pernah benar-benar pulih.
  //  • Tabel "pengguna" TIDAK ikut dipulihkan (bisa mengunci Admin sekarang).
  //  • Sebelum menulis: antrean lokal dikirim dulu dan dibuat backup pengaman
  //    kondisi saat ini (kunci terpisah "-sebelum-restore"). Kalau salah satu
  //    gagal, restore dibatalkan dan data tidak berubah.
  //  • Hanya tahun kontrol yang ADA di snapshot yang direkonsiliasi.
  const restoreBackup = useCallback(async (snapshotData, opsi = {}) => {
    const jurnalDisertakan = opsi.jurnalDisertakan ?? Object.prototype.hasOwnProperty.call(snapshotData || {}, "jurnalUmum");
    const online = !!(firebaseDB && user && basePathRef.current);

    if (online) {
      await flushWriteQueue();
      const tertunda = await queueCount();
      if (tertunda > 0) {
        return { ok: false, failed: ["antrean"], message: `Restore DIBATALKAN: masih ada ${tertunda} perubahan yang belum terkirim ke server. Sambungkan internet, tunggu sinkron selesai, lalu ulangi. Data tidak diubah.` };
      }
      const pengaman = await backupNow(null, { reason: "sebelum-restore", termasukJurnal: jurnalDisertakan, sufiks: "sebelum-restore" });
      if (!pengaman.cloudOk) {
        return { ok: false, failed: ["backup-pengaman"], message: `Restore DIBATALKAN: backup pengaman kondisi saat ini gagal (${pengaman.cloudError}). Data tidak diubah.` };
      }
    }

    // HPP RAHASIA: snapshot format lama menyimpan hargaModal di dalam produk — pecah ke produkHpp.
    const hanyaYangAda = !!opsi.hanyaYangAda;
    const ada = (k) => !hanyaYangAda || Object.prototype.hasOwnProperty.call(snapshotData || {}, k);
    const restoredMentah = { ...(hanyaYangAda ? db : DB_EMPTY), ...snapshotData, pengguna: db.pengguna };
    const { dbBersih: restored } = bersihkanProdukHpp({ produk: [], produkHpp: {} }, {
      ...restoredMentah, produkHpp: restoredMentah.produkHpp || {} });
    if (!jurnalDisertakan) restored.jurnalUmum = db.jurnalUmum;
    setDB(restored);
    saveLocalDB(restored);
    flushLocalDBNow(); // hindari race dengan write lama yang masih ditunda debounce

    if (online) {
      const hasil = await jalankanRestore(fbApi(), snapshotData, { jurnalDisertakan, hanyaYangAda });
      await naikkanEpoch();
      // Tahun-tahun kontrol yang baru dipulihkan harus resmi "termuat" supaya
      // tidak hilang dari layar saat recompute berikutnya.
      (hasil.tahunKontrol || []).forEach(year => loadKontrolYear(year));
      if (!hasil.ok) {
        const daftar = [...new Set(hasil.gagal.map(g => g.nama))];
        return { ok: false, failed: daftar, message: `Sebagian data GAGAL dipulihkan: ${daftar.join(", ")}. Penyebab pertama: ${hasil.gagal[0].pesan}. Muat ulang aplikasi untuk melihat kondisi data yang sebenarnya di server, lalu coba lagi. Kondisi sebelum restore tersimpan di backup "...-sebelum-restore".` };
      }
      return { ok: true };
    }

    // Mode lokal tanpa Firebase: antrean per-record (dikirim NANTI saat Firebase tersedia).
    const updates = {};
    LIST_TABLES.forEach(key => {
      if (key === "pengguna" || !ada(key)) return;
      (restored[key] || []).forEach(rec => {
        const p = (key === "kontrol" || key === "jurnalUmum") ? `${key}/${kontrolYearOf(rec)}/${rec.id}` : `${key}/${rec.id}`;
        updates[p] = rec;
      });
    });
    if (ada("stokAwal")) updates.stokAwal = restored.stokAwal || {};
    if (ada("bagiHasilConfig")) updates.bagiHasilConfig = restored.bagiHasilConfig ?? null;
    Object.entries(restored.produkHpp || {}).forEach(([pid, v]) => { updates[`produkHpp/${pid}`] = v; });
    pushUpdates(updates);
    return { ok: true };
  }, [user, flushWriteQueue, backupNow, pushUpdates, loadKontrolYear, db]);

  // ✅ FIX (audit): Reset versi lama menulis null di ROOT tabel — ditolak rules
  // untuk kontrol/penyesuaian/jurnalUmum/dst — sehingga hanya master data
  // (toko/wilayah/rute/produk) yang terhapus dan kontrol jadi yatim. Sekarang:
  //  1. antrean lokal dikirim dulu (supaya tidak menulis balik data lama),
  //  2. backup pengaman LENGKAP (termasuk jurnal) dibuat dan HARUS berhasil,
  //  3. data transaksi dihapus per record, baru master data; kalau ada tahap
  //     yang gagal, proses berhenti tanpa menyentuh master data,
  //  4. tabel "pengguna" tidak ikut dihapus.
  const resetDB = useCallback(async () => {
    const bersihkanLokal = () => {
      const kosong = { ...DB_EMPTY, pengguna: db.pengguna };
      setDB(kosong);
      saveLocalDB(kosong);
      flushLocalDBNow();
      kontrolByYearRef.current = {};
      setLoadedKontrolYears([]);
      setAvailableKontrolYears([]);
      jurnalByYearRef.current = {};
    };
    if (!(firebaseDB && user && basePathRef.current)) { bersihkanLokal(); return { ok: true, lokal: true }; }

    await flushWriteQueue();
    const tertunda = await queueCount();
    if (tertunda > 0) {
      return { ok: false, message: `Reset DIBATALKAN: masih ada ${tertunda} perubahan yang belum terkirim ke server. Sambungkan internet dan tunggu sinkron selesai dulu. Tidak ada data yang dihapus.` };
    }
    const pengaman = await backupNow(null, { reason: "sebelum-reset", termasukJurnal: true, sufiks: "sebelum-reset" });
    if (!pengaman.cloudOk) {
      return { ok: false, message: `Reset DIBATALKAN: backup pengaman gagal (${pengaman.cloudError}). Tidak ada data yang dihapus.` };
    }
    const hasil = await jalankanReset(fbApi());
    await naikkanEpoch();
    if (!hasil.ok) {
      const g = hasil.gagal[0];
      return { ok: false, message: `Reset BERHENTI di tahap "${hasil.tahap}" (${hasil.gagal.length} path gagal, contoh: ${g.path} — ${g.pesan}). Master data tidak dihapus supaya tidak ada data yatim. Backup pengaman ada di menu Backup & Restore (kunci "...-sebelum-reset").` };
    }
    bersihkanLokal();
    return { ok: true, dihapus: hasil.dihapus };
  }, [user, db.pengguna, flushWriteQueue, backupNow]);

  // ─────────────────────────────────────────────
  //  ARSIP TAHUN LAMA (Google Drive) — hemat kuota Realtime Database
  // ─────────────────────────────────────────────
  // "kontrol" adalah tabel yang paling cepat membesar (bertambah tiap
  // kunjungan x tiap toko x tiap bulan), jadi paling berpengaruh ke kuota
  // gratis RTDB (1GB). Data tahun-tahun lama jarang dibuka lagi setelah
  // laporan tahunannya selesai, jadi kita pindahkan ke Google Drive (15GB
  // gratis, tanpa perlu upgrade paket Firebase) sebagai SATU file JSON per
  // tahun — jauh lebih hemat daripada tetap tersimpan sebagai ribuan node
  // di RTDB. Data TIDAK dihapus permanen: tetap bisa dilihat & diexport
  // kapan saja lewat viewArchivedKontrolYear di bawah.
  //
  // Index ringan (fileId per tahun) disimpan di RTDB path
  // `kontrolArchiveIndex` supaya daftar "sudah diarsipkan" bisa ditampilkan
  // tanpa perlu login/panggil Drive API dulu — token Google (popup) baru
  // diminta saat admin benar-benar klik Lihat/Export/Hapus/Arsipkan.
  const [archivedKontrolYears, setArchivedKontrolYears] = useState([]); // tahun yang sudah diarsipkan (dari index ringan)
  // Beritahu recalcTokoStok (dataHelpers) tahun kontrol mana yang TIDAK ada di
  // memori: tahun di cloud yang belum dimuat + tahun yang sudah diarsipkan.
  // Dipakai sebagai pengaman supaya stok toko tidak ditimpa angka salah.
  useEffect(() => {
    const belumDimuat = (availableKontrolYears || []).filter(y => !(loadedKontrolYears || []).includes(y));
    setTahunKontrolTidakTerlihat([...belumDimuat, ...(archivedKontrolYears || [])]);
  }, [availableKontrolYears, loadedKontrolYears, archivedKontrolYears]);
  // Agregat pcs terjual/revenue/bonus PER TAHUN yang sudah diarsipkan — dibaca
  // dari field agregat di kontrolArchiveIndex/{tahun} (lihat archiveKontrolYear
  // & recalcArchivedYearAgregat di bawah). Tahun yang diarsipkan SEBELUM fitur
  // ini ada tidak akan punya field ini sampai admin klik "Hitung Ulang".
  const [archivedKontrolAgregat, setArchivedKontrolAgregat] = useState({}); // { [year]: { totalTerjualTahun, totalRevTahun, totalBonusTahun, agregatComputedAt } | undefined }
  const archiveIndexRef = useRef({}); // { [year]: { fileId, driveLink, ...agregat } } — untuk lookup fileId tanpa query ulang

  const refreshArchivedYears = useCallback(async () => {
    if (!firebaseDB) return;
    try {
      const { db: rtdb, ref, get } = firebaseDB;
      const snap = await get(ref(rtdb, `gwg_data/shared/kontrolArchiveIndex`));
      const all = snap.val() || {};
      archiveIndexRef.current = all;
      setArchivedKontrolYears(Object.keys(all).sort());
      const agregat = {};
      Object.entries(all).forEach(([year, entry]) => {
        if (entry?.totalTerjualTahun !== undefined) {
          agregat[year] = {
            totalTerjualTahun: entry.totalTerjualTahun,
            totalRevTahun: entry.totalRevTahun,
            totalBonusTahun: entry.totalBonusTahun,
            agregatComputedAt: entry.agregatComputedAt,
          };
        }
      });
      setArchivedKontrolAgregat(agregat);
    } catch (e) { console.warn("Gagal memuat daftar arsip:", e); }
  }, []);

  useEffect(() => { if (user && firebaseDB) refreshArchivedYears(); }, [user, refreshArchivedYears]);

  // ─────────────────────────────────────────────
  //  ARSIP "jurnalUmum" PER TAHUN (Google Drive) — sama pola dengan arsip
  //  "kontrol" di atas. Ini mengisi kekosongan yang dicatat di Fase 6/7:
  //  "jurnalUmum belum ada mekanisme arsip". Index ringan disimpan di
  //  `jurnalArchiveIndex/{tahun}`.
  // ─────────────────────────────────────────────
  const [archivedJurnalYears, setArchivedJurnalYears] = useState([]);
  const refreshArchivedJurnalYears = useCallback(async () => {
    if (!firebaseDB) return;
    try {
      const { db: rtdb, ref, get } = firebaseDB;
      const snap = await get(ref(rtdb, `gwg_data/shared/jurnalArchiveIndex`));
      setArchivedJurnalYears(Object.keys(snap.val() || {}).sort());
    } catch (e) { console.warn("Gagal memuat daftar arsip jurnal:", e); }
  }, []);
  useEffect(() => { if (user && firebaseDB) refreshArchivedJurnalYears(); }, [user, firebaseDB, refreshArchivedJurnalYears]);

  // Arsipkan SELURUH entry jurnalUmum (baik yang aktif MAUPUN yang sudah
  // void) satu tahun ke Drive, lalu hapus dari RTDB. SENGAJA tidak
  // memisahkan "hanya hapus yang void" — entry yang masih aktif di bulan
  // yang sama tetap dibutuhkan kalau admin suatu saat "Buka Kunci" bulan
  // itu lagi (bukaKunciBulan() di NeracaKeuangan.jsx menghapus snapshot
  // saldoAkunBulanan dan mengandalkan jurnalUmum mentah untuk dihitung
  // ulang) — jadi meng-arsipkan per BLOK TAHUN PENUH (bukan prune baris per
  // baris) adalah satu-satunya cara yang aman: begitu diarsipkan, admin
  // paham konsekuensinya sama seperti arsip "kontrol" (data dipindah, kalau
  // mau dibuka lagi harus direstore dulu dari arsip).
  //
  // ⚠️ SEBAIKNYA hanya arsipkan tahun yang SEMUA bulannya sudah Tutup Buku
  // (ada snapshot `saldoAkunBulanan` untuk tiap bulan Jan–Des tahun itu) —
  // fungsi ini TIDAK memblokir kalau belum, tapi memberi peringatan lewat
  // field `semuaBulanTertutup` di hasilnya supaya UI bisa menampilkannya
  // sebelum admin konfirmasi.
  const archiveJurnalTahun = useCallback(async (year) => {
    year = String(year);
    if (!user || !firebaseDB) return { ok: false, message: "Firebase belum siap." };
    const { db: rtdb, ref, get, set } = firebaseDB;
    let pointOfNoReturn = false;
    try {
      const snap = await get(ref(rtdb, `gwg_data/shared/jurnalUmum/${year}`));
      const yearData = snap.val();
      if (!yearData || Object.keys(yearData).length === 0) {
        return { ok: false, message: `Tidak ada data jurnal tahun ${year} untuk diarsipkan.` };
      }
      const recordCount = Object.keys(yearData).length;

      const bulanTahunIni = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
      const semuaBulanTertutup = bulanTahunIni.every(bk => !!(db.saldoAkunBulanan || {})[bk]);

      const archivedAt = new Date().toISOString();
      const fileData = await gdriveUploadJSON(
        `gwg_arsip_jurnal_${year}.json`,
        { year, archivedAt, recordCount, data: yearData },
        `${loadAppConfig().brand.appName || "App"} - Arsip Jurnal Umum (Akuntansi) tahun ${year}`
      );
      if (!fileData?.id) {
        return { ok: false, message: "Upload arsip jurnal tampak gagal (tidak dapat file ID) — data ASLI di database tidak diubah, aman untuk dicoba lagi." };
      }

      await set(ref(rtdb, `gwg_data/shared/jurnalUmum/${year}`), null);
      pointOfNoReturn = true;

      const cleanupWarnings = [];
      try {
        await set(ref(rtdb, `gwg_data/shared/jurnalYearsIndex/${year}`), null);
      } catch (e) {
        cleanupWarnings.push(`index tahun (jurnalYearsIndex) gagal dibersihkan: ${e.message}`);
      }
      try {
        await set(ref(rtdb, `gwg_data/shared/jurnalArchiveIndex/${year}`), {
          fileId: fileData.id,
          driveLink: fileData.webViewLink || `https://drive.google.com/file/d/${fileData.id}/view`,
          archivedAt, recordCount, semuaBulanTertutup,
        });
      } catch (e) {
        cleanupWarnings.push(`daftar arsip (jurnalArchiveIndex) gagal dicatat: ${e.message}`);
      }

      setDB(prev => {
        const next = { ...prev, jurnalUmum: (prev.jurnalUmum || []).filter(rec => kontrolYearOf(rec) !== year) };
        saveLocalDB(next);
        return next;
      });
      await refreshArchivedJurnalYears();

      const baseMsg = `${recordCount} entry jurnal tahun ${year} berhasil diarsipkan ke Google Drive dan dihapus dari database aktif.`;
      const warnMsg = !semuaBulanTertutup ? ` Perhatian: belum semua bulan tahun ${year} ditutup buku (di-snapshot) — pastikan tidak perlu "Buka Kunci" bulan manapun di tahun ini lagi sebelum mengarsipkan.` : "";
      return { ok: true, recordCount, semuaBulanTertutup, cleanupWarnings, message: `${baseMsg}${warnMsg}${cleanupWarnings.length ? " Catatan: " + cleanupWarnings.join(" ") : ""}` };
    } catch (e) {
      console.warn(`Gagal mengarsipkan jurnal tahun ${year}:`, e);
      if (pointOfNoReturn) {
        return { ok: false, partiallyDone: true, message: `Data jurnal tahun ${year} sudah terlanjur terhapus dari database aktif dan sudah tersimpan di Google Drive, tapi ada masalah lanjutan (${e.message}). Cek "jurnalArchiveIndex" — kalau file Drive-nya ada, data AMAN.` };
      }
      return { ok: false, message: `Gagal mengarsipkan jurnal: ${e.message}. Data ASLI tidak diubah — aman untuk dicoba lagi.` };
    }
  }, [user, db.saldoAkunBulanan, refreshArchivedJurnalYears]);

  // Pindahkan satu tahun data kontrol dari RTDB → Google Drive.
  // Urutan PENTING demi keamanan data: upload & VERIFIKASI dulu baru hapus
  // dari RTDB — kalau upload gagal di tengah jalan, data asli di RTDB tidak
  // disentuh sama sekali (tidak ada risiko kehilangan data).
  const archiveKontrolYear = useCallback(async (year) => {
    year = String(year);
    if (!user || !firebaseDB) return { ok: false, message: "Firebase belum siap." };
    const { db: rtdb, ref, get, set } = firebaseDB;
    let pointOfNoReturn = false; // true setelah kontrol/{year} berhasil dihapus dari RTDB
    try {
      // 1) Ambil seluruh data tahun ini langsung dari RTDB (bukan dari
      //    state lokal, supaya akurat walau tahun ini belum/sudah pernah
      //    dimuat manual di perangkat ini).
      const snap = await get(ref(rtdb, `gwg_data/shared/kontrol/${year}`));
      const yearData = snap.val();
      if (!yearData || Object.keys(yearData).length === 0) {
        return { ok: false, message: `Tidak ada data kontrol tahun ${year} untuk diarsipkan.` };
      }
      const recordCount = Object.keys(yearData).length;

      // 1b) Hitung agregat (pcs terjual/revenue/bonus) tahun ini SEBELUM
      //     datanya dihapus dari RTDB — supaya Kewajiban Dana Cadangan
      //     Kumulatif (lihat neracaHelpers.js → hitungDanaCadanganKumulatif)
      //     tetap akurat walau tahun ini nanti hilang dari db.kontrol aktif.
      //     Pakai db.produk yang berlaku SAAT INI (harga sekarang) — untuk
      //     totalTerjualTahun (pcs) ini tidak masalah karena tidak
      //     bergantung harga sama sekali.
      const agregatTahunIni = hitungAgregatTahunKontrol(yearData, db.produk);

      // 2) Upload sebagai satu file JSON ke Google Drive. Kalau upload
      //    gagal (exception dilempar dari dalam gdriveUploadJSON), fungsi
      //    berhenti di sini lewat catch di bawah — RTDB tidak disentuh.
      const archivedAt = new Date().toISOString();
      const fileData = await gdriveUploadJSON(
        `gwg_arsip_kontrol_${year}.json`,
        { year, archivedAt, recordCount, data: yearData },
        `${loadAppConfig().brand.appName || "App"} - Arsip Kontrol Bulanan tahun ${year}`
      );
      if (!fileData?.id) {
        return { ok: false, message: "Upload arsip tampak gagal (tidak dapat file ID) — data ASLI di database tidak diubah, aman untuk dicoba lagi." };
      }

      // 3) Baru sekarang aman menghapus dari RTDB + hentikan listener
      //    tahun tsb kalau sedang aktif, dan perbarui index (sekarang
      //    menyimpan fileId Drive, bukan cuma `true`).
      if (kontrolYearUnsubsRef.current[year]) {
        kontrolYearUnsubsRef.current[year]();
        delete kontrolYearUnsubsRef.current[year];
      }
      delete kontrolByYearRef.current[year];
      if (jurnalYearUnsubsRef.current[year]) { jurnalYearUnsubsRef.current[year](); delete jurnalYearUnsubsRef.current[year]; }
      delete jurnalByYearRef.current[year];

      // ✅ FIX BUG #3: sebelum baris ini, kalau salah satu langkah di bawah
      // gagal (mis. karena permission-denied di rules), error-nya lolos ke
      // catch paling luar yang isi pesannya "data ASLI tidak diubah" — padahal
      // `kontrol/{year}` di bawah ini SUDAH dihapus dari database aktif duluan.
      // Sekarang, begitu baris hapus `kontrol/{year}` di bawah berhasil, kita
      // anggap sudah "titik tanpa jalan balik" (point of no return): upload
      // Drive sudah sukses & data live sudah terhapus, jadi pesan error
      // sesudah titik ini TIDAK BOLEH lagi bilang "data aman/tidak diubah".
      // Langkah pembersihan index (kontrolYearsIndex, kontrolArchiveIndex)
      // juga dibuat best-effort satu-satu — kalau salah satu gagal, yang lain
      // tetap dicoba, dan hasil akhirnya tetap dilaporkan sebagai SUKSES
      // (recordCount tersimpan) tapi dengan catatan langkah mana yang perlu
      // dicek manual, bukan seolah-olah seluruh proses gagal total.
      await set(ref(rtdb, `gwg_data/shared/kontrol/${year}`), null);
      pointOfNoReturn = true;

      const cleanupWarnings = [];
      try {
        await set(ref(rtdb, `gwg_data/shared/kontrolYearsIndex/${year}`), null);
      } catch (e) {
        console.warn(`Gagal membersihkan kontrolYearsIndex/${year}:`, e);
        cleanupWarnings.push(`index tahun (kontrolYearsIndex) — coba lagi lewat menu Arsip, atau abaikan (tidak memengaruhi data yang sudah diarsipkan).`);
      }
      try {
        await set(ref(rtdb, `gwg_data/shared/kontrolArchiveIndex/${year}`), {
          fileId: fileData.id,
          driveLink: fileData.webViewLink || `https://drive.google.com/file/d/${fileData.id}/view`,
          archivedAt, recordCount,
          totalTerjualTahun: agregatTahunIni.totalTerjualTahun,
          totalRevTahun: agregatTahunIni.totalRevTahun,
          totalBonusTahun: agregatTahunIni.totalBonusTahun,
          agregatComputedAt: archivedAt,
        });
      } catch (e) {
        console.warn(`Gagal mencatat kontrolArchiveIndex/${year}:`, e);
        cleanupWarnings.push(`daftar arsip (kontrolArchiveIndex) — file sudah ada di Google Drive, tapi mungkin tidak muncul di daftar "Riwayat Arsip" sampai dicatat ulang.`);
      }

      await naikkanEpoch();

      // 4) Bersihkan tahun ini dari state lokal (db.kontrol gabungan)
      //    supaya UI tidak lagi menampilkan data yang sudah dipindah.
      setLoadedKontrolYears(prev => prev.filter(y => y !== year));
      setDB(prev => {
        const next = { ...prev, kontrol: prev.kontrol.filter(rec => kontrolYearOf(rec) !== year) };
        saveLocalDB(next);
        return next;
      });
      await refreshArchivedYears();

      const baseMsg = `${recordCount} data kontrol tahun ${year} berhasil diarsipkan ke Google Drive dan dihapus dari database aktif.`;
      const message = cleanupWarnings.length > 0
        ? `${baseMsg} Namun ada langkah pembersihan tambahan yang gagal: ${cleanupWarnings.join(" ")}`
        : baseMsg;
      return { ok: true, recordCount, cleanupWarnings, message };
    } catch (e) {
      console.warn(`Gagal mengarsipkan tahun ${year}:`, e);
      if (pointOfNoReturn) {
        // Data live SUDAH terhapus (dan sudah tersimpan aman di Drive) —
        // jangan lagi bilang "data ASLI tidak diubah", supaya admin tidak
        // salah kira proses belum jalan sama sekali dan mengulang upload.
        return { ok: false, partiallyDone: true, message: `Data kontrol tahun ${year} sudah terlanjur terhapus dari database aktif dan sudah tersimpan di Google Drive, tapi ada masalah lanjutan (${e.message}). Cek menu "Riwayat Arsip" — kalau file Drive-nya ada, data AMAN, tidak perlu upload ulang.` };
      }
      return { ok: false, message: `Gagal mengarsipkan: ${e.message}. Data ASLI tidak diubah — aman untuk dicoba lagi.` };
    }
  }, [user, refreshArchivedYears, db.produk]);

  // Unduh & baca isi satu file arsip dari Drive — HANYA UNTUK DILIHAT/
  // DIEXPORT, tidak ditulis balik ke db.kontrol aktif (supaya tidak
  // tercampur/konflik dengan data yang sedang live-sync). Dipanggil dari
  // UI saat admin klik "Lihat" pada tahun yang sudah diarsipkan.
  const viewArchivedKontrolYear = useCallback(async (year) => {
    year = String(year);
    const entry = archiveIndexRef.current[year];
    if (!entry?.fileId) return { ok: false, message: "Data arsip tahun ini tidak ditemukan di index.", records: [] };
    try {
      const parsed = await gdriveDownloadJSON(entry.fileId);
      const records = mapToArr(parsed.data || {});
      return { ok: true, records, archivedAt: parsed.archivedAt, recordCount: parsed.recordCount ?? records.length };
    } catch (e) {
      console.warn(`Gagal membaca arsip tahun ${year}:`, e);
      return { ok: false, message: `Gagal membuka arsip dari Google Drive: ${e.message}`, records: [] };
    }
  }, []);

  // Hitung ulang agregat (pcs terjual/revenue/bonus) untuk SATU tahun arsip
  // LAMA yang dibuat sebelum fitur agregat ini ada (kontrolArchiveIndex/{tahun}
  // belum punya field totalTerjualTahun). Download ulang file JSON arsipnya
  // dari Drive sekali, hitung, lalu simpan permanen ke index — supaya ke
  // depannya tidak perlu diunduh ulang lagi. Dipanggil dari tombol "Hitung
  // Ulang Sekarang" di Laporan Neraca saat ada arsip yang belum lengkap.
  // ⚠️ totalRevTahun hasil ini pakai HARGA PRODUK SAAT INI (bukan harga
  // historis saat tahun itu berjalan) — jadi hanya estimasi. totalTerjualTahun
  // (pcs, satu-satunya yang dipakai Dana Cadangan Kumulatif) tetap akurat
  // karena tidak bergantung harga sama sekali.
  const recalcArchivedYearAgregat = useCallback(async (year) => {
    year = String(year);
    if (!firebaseDB) return { ok: false, message: "Firebase belum siap." };
    const entry = archiveIndexRef.current[year];
    if (!entry?.fileId) return { ok: false, message: "Data arsip tahun ini tidak ditemukan di index." };
    try {
      const parsed = await gdriveDownloadJSON(entry.fileId);
      const agregat = hitungAgregatTahunKontrol(parsed.data || {}, db.produk);
      const agregatComputedAt = new Date().toISOString();
      const { db: rtdb, ref, set } = firebaseDB;
      const updatedEntry = { ...entry,
        totalTerjualTahun: agregat.totalTerjualTahun,
        totalRevTahun: agregat.totalRevTahun,
        totalBonusTahun: agregat.totalBonusTahun,
        agregatComputedAt,
      };
      await set(ref(rtdb, `gwg_data/shared/kontrolArchiveIndex/${year}`), updatedEntry);
      archiveIndexRef.current = { ...archiveIndexRef.current, [year]: updatedEntry };
      setArchivedKontrolAgregat(prev => ({ ...prev, [year]: {
        totalTerjualTahun: agregat.totalTerjualTahun,
        totalRevTahun: agregat.totalRevTahun,
        totalBonusTahun: agregat.totalBonusTahun,
        agregatComputedAt,
      } }));
      return { ok: true, ...agregat };
    } catch (e) {
      console.warn(`Gagal menghitung ulang agregat arsip tahun ${year}:`, e);
      return { ok: false, message: `Gagal mengunduh/menghitung arsip dari Google Drive: ${e.message}` };
    }
  }, [db.produk]);

  // Export arsip ke file yang bisa dibuka di HP/komputer manapun (JSON
  // mentah — untuk Excel/CSV, ambil `records`-nya lewat viewArchivedKontrolYear
  // lalu pakai exportExcel/exportCSV yang sudah ada, dipanggil dari UI).
  const exportArchivedKontrolYear = useCallback(async (year) => {
    const result = await viewArchivedKontrolYear(year);
    if (!result.ok) return result;
    downloadJSON(`arsip_kontrol_${year}`, result.records);
    return result;
  }, [viewArchivedKontrolYear]);

  // Hapus permanen satu arsip dari Google Drive (dipisah dari
  // archiveKontrolYear supaya penghapusan permanen selalu perlu langkah
  // eksplisit tersendiri dari admin — bukan efek samping otomatis dari
  // aksi lain).
  const deleteArchivedKontrolYear = useCallback(async (year) => {
    year = String(year);
    const entry = archiveIndexRef.current[year];
    if (!firebaseDB) return { ok: false, message: "Firebase belum siap." };
    if (!entry?.fileId) return { ok: false, message: "Data arsip tahun ini tidak ditemukan di index." };
    try {
      await gdriveDeleteFile(entry.fileId);
      const { db: rtdb, ref, set } = firebaseDB;
      await set(ref(rtdb, `gwg_data/shared/kontrolArchiveIndex/${year}`), null);
      await refreshArchivedYears();
      return { ok: true };
    } catch (e) {
      return { ok: false, message: `Gagal menghapus arsip dari Google Drive: ${e.message}` };
    }
  }, [refreshArchivedYears]);

  // Ambil daftar email yang sedang diblokir (sudah dihapus admin) dari
  // Firebase, supaya bisa ditampilkan & dikelola di UI Tab Pengguna.
  const listDeletedUsers = useCallback(async () => {
    if (!firebaseDB) {
      // Mode lokal (tanpa Firebase): baca dari localStorage saja
      try {
        const local = JSON.parse(localStorage.getItem("gwg_deletedUsers") || "{}");
        return Object.keys(local).map(key => ({ key, email: decodeEmailKey(key) }));
      } catch { return []; }
    }
    try {
      const { db: rtdb, ref, get } = firebaseDB;
      const snap = await get(ref(rtdb, `gwg_data/shared/deletedUsers`));
      const all = snap.val() || {};
      return Object.keys(all).map(key => ({ key, email: decodeEmailKey(key) }));
    } catch (e) {
      console.warn("Gagal memuat daftar email diblokir:", e);
      return [];
    }
  }, []);

  // Hapus satu email dari blacklist, supaya pengguna tsb bisa kembali
  // ter-auto-register (sebagai Sales) saat login berikutnya.
  const restoreDeletedUser = useCallback((emailKey) => {
    if (firebaseDB) {
      const { db: rtdb, ref, set } = firebaseDB;
      set(ref(rtdb, `gwg_data/shared/deletedUsers/${emailKey}`), null).catch(console.warn);
    }
    deletedUsersRef.current = { ...deletedUsersRef.current };
    delete deletedUsersRef.current[emailKey];
    try {
      const local = JSON.parse(localStorage.getItem("gwg_deletedUsers") || "{}");
      delete local[emailKey];
      localStorage.setItem("gwg_deletedUsers", JSON.stringify(local));
    } catch {}
  }, []);

  // Ringkasan gabungan seluruh tahun terarsip: total pcs terjual (buat
  // ditambahkan ke Dana Cadangan Kumulatif via neracaHelpers.js), plus flag
  // kalau ada tahun terarsip yang BELUM punya agregat tersimpan (arsip lama
  // dari sebelum fitur ini ada) — supaya UI bisa munculkan peringatan +
  // tombol "Hitung Ulang Sekarang" alih-alih diam-diam kurang akurat.
  const totalArsipPcsTerjual = useMemo(() => {
    let total = 0;
    let adaYangPerluDihitungUlang = false;
    const tahunPerluDihitungUlang = [];
    archivedKontrolYears.forEach(year => {
      const agregat = archivedKontrolAgregat[year];
      if (agregat?.totalTerjualTahun !== undefined) {
        total += agregat.totalTerjualTahun;
      } else {
        adaYangPerluDihitungUlang = true;
        tahunPerluDihitungUlang.push(year);
      }
    });
    return { total, adaYangPerluDihitungUlang, tahunPerluDihitungUlang };
  }, [archivedKontrolYears, archivedKontrolAgregat]);

  // ═══════════════════════════════════════════════════════════════════
  //  FASE 1 DOUBLE-ENTRY ACCOUNTING — mesin posting (lihat akuntansiHelpers.js
  //  & RANCANGAN-double-entry.md). Fungsi-fungsi ini murni infrastruktur;
  //  BELUM ada titik input (Kas/Aset/Hutang/Kontrol) yang memanggilnya
  //  otomatis — itu Fase 2 dst. Diekspos di sini supaya siap dipakai.
  // ═══════════════════════════════════════════════════════════════════

  // Posting 1 entry jurnal baru. Melempar Error kalau tidak balance (lihat
  // validateJurnal di akuntansiHelpers.js) — SENGAJA gagal keras, bukan
  // menyimpan entry timpang. `createdBy` sebaiknya diisi email/id user aktif
  // (dari App.jsx) untuk audit trail.
  // ✅ Saklar akuntansi (lib/akuntansiAktif.js): kalau mati, atau transaksinya bertanggal sebelum
  // "mulai", jurnal TIDAK diposting (return null). Semua pemanggil memakai try/catch dan tidak
  // bergantung pada nilai kembaliannya, jadi melewatkan posting aman.
  const postJurnal = useCallback(({ tanggal, sumberTipe, sumberId, keterangan, baris, createdBy }) => {
    if (!akuntansiBerlaku({ pengaturan: db.pengaturan }, tanggal)) return null;
    const entry = buatEntryJurnal({ tanggal, sumberTipe, sumberId, keterangan, baris, createdBy });
    addRecord("jurnalUmum", entry);
    return entry;
  }, [addRecord, db.pengaturan]);

  // Batalkan 1 entry jurnal: entry LAMA ditandai void:true (TIDAK dihapus —
  // audit trail harus utuh), lalu entry BARU dibuat berisi baris kebalikan
  // supaya saldo akun tetap benar. Dipakai saat transaksi sumbernya
  // diedit/dihapus (Fase 2 dst akan memanggil ini otomatis dari
  // updateRecord/deleteRecord tabel sumber terkait).
  const voidJurnal = useCallback((entryId, { alasan, createdBy } = {}) => {
    const entryLama = (db.jurnalUmum || []).find(j => j.id === entryId);
    if (!entryLama) return { ok: false, message: "Entry jurnal tidak ditemukan." };
    if (entryLama.void) return { ok: false, message: "Entry ini sudah pernah dibatalkan sebelumnya." };
    // ✅ FIX (audit — akar masalah siklus Tutup Buku tak berhenti, lihat
    // catatan lengkap di buatEntryPembalik(), akuntansiHelpers.js): entry
    // PEMBALIK tidak boleh dibalik lagi — membalik sebuah pembalik artinya
    // justru MENEGASKAN KEMBALI efek entry asli yang harusnya sudah batal.
    // Pemanggil (jurnalAktifSumber dkk) sudah dibenahi untuk tidak
    // menyertakan entry pembalik sejak awal — guard ini cuma jaring
    // pengaman kedua kalau ada jalur lain yang lolos.
    if (entryLama.isPembalik) return { ok: false, message: "Entry ini adalah entry pembalik — tidak boleh dibatalkan lagi." };
    // Akuntansi mati / entri ini sebelum tanggal mulai: jurnal lama dibiarkan apa adanya (tidak
    // dibalik), konsisten dengan postJurnal yang juga tidak membuat jurnal pengganti.
    if (!akuntansiBerlaku({ pengaturan: db.pengaturan }, entryLama.tanggal)) return { ok: true, dilewati: true };
    const entryBalik = buatEntryPembalik(entryLama, { keterangan: alasan, createdBy });
    updateRecord("jurnalUmum", entryId, { void: true, voidAt: Date.now(), voidKeterangan: alasan || "" });
    addRecord("jurnalUmum", entryBalik);
    return { ok: true, entryBalik };
  }, [db.jurnalUmum, db.pengaturan, updateRecord, addRecord]);

  // Isi `daftarAkun` dengan Chart of Accounts default — HANYA kalau memang
  // masih kosong (instalasi baru/migrasi pertama). Sengaja TIDAK dipanggil
  // otomatis dari dalam hook ini (useDB tidak tahu role user yang login) —
  // App.jsx yang memanggil, digerbangi `isAdmin` di sisi pemanggil, dengan
  // Firebase Rules sebagai penjaga terakhir kalau ada yang mencoba memanggil
  // tanpa izin.
  const seedDaftarAkunJikaKosong = useCallback(() => {
    if (db.daftarAkun && Object.keys(db.daftarAkun).length > 0) {
      return { ok: false, message: "daftarAkun sudah terisi — tidak ditimpa." };
    }
    save(prev => ({ ...prev, daftarAkun: DEFAULT_DAFTAR_AKUN }));
    return { ok: true };
  }, [db, save]);

  // HPP RAHASIA: gabungkan produkHpp → produk[i].hargaModal HANYA di keluaran hook. Untuk Sales
  // produkHpp kosong, jadi `db` yang keluar sama persis dengan state (tanpa hargaModal).
  const produkGabung = useMemo(() => gabungkanHppKeProduk(db.produk, db.produkHpp), [db.produk, db.produkHpp]);
  const dbGabung = useMemo(() => (produkGabung === db.produk ? db : { ...db, produk: produkGabung }), [db, produkGabung]);
  return { db: dbGabung, addRecord, updateRecord, deleteRecord, resetDB, updateStokToko, save, syncing, lastSync, lastSendOk, sendProgressAt, sendError, syncError, writeDenied, clearWriteDenied, retryDenied, discardDenied, exportDenied, kirimSekarang, getRingkasAntrean, pindahIdPengguna, eksporPenuh, pendingSync, cloudLoaded, dataStillSyncing: dataStillSyncing || muatTertahan, backupNow, listBackups, muatIsiBackup, restoreBackup, deletedUsersRef, listDeletedUsers, restoreDeletedUser, loadedKontrolYears, availableKontrolYears, loadKontrolYear, runKontrolYearMigration, archivedKontrolYears, archiveKontrolYear, viewArchivedKontrolYear, exportArchivedKontrolYear, deleteArchivedKontrolYear, archivedKontrolAgregat, recalcArchivedYearAgregat, totalArsipPcsTerjual, postJurnal, voidJurnal, seedDaftarAkunJikaKosong, archiveJurnalTahun, archivedJurnalYears };
}



// ─────────────────────────────────────────────
//  DERIVED ANALYTICS
// ─────────────────────────────────────────────
