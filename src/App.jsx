import { useAksesServer } from "./hooks/useAksesServer";
import { wajibLokasi } from "./lib/lokasi";
import { tahunBelumDimuat, tahunSebelumnyaOtomatis, BULAN_AKHIR_MUAT_TAHUN_SEBELUMNYA } from "./lib/tahunKontrol";
import { wajibFoto } from "./lib/wajibFoto";
import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, lazy } from "react";
import { PanelTab } from "./components/PanelTab";
import { BottomNav } from "./components/BottomNav";
import { ukuranTampilan, terapkanUkuran } from "./lib/tampilan";
import { wilayahPengguna } from "./lib/wilayahAkses";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { T } from "./theme/tokens";
import { loadAppConfig, saveAppConfig, getBrandLogo, samaIsi } from "./config/appConfig";
import { fetchRemoteConfig, pushRemoteBranding, bootstrapClaimSuperAdmin } from "./lib/remoteConfig";
import { SetupWizard } from "./features/setup/SetupWizard";
import { DB_EMPTY } from "./config/dbEmpty";
import { FIREBASE_CONFIGURED } from "./firebase/config";
import { firebaseDB } from "./firebase/init";
import { SUPER_ADMIN_EMAIL, isSuperAdminEmail, SUPER_ADMIN_CANONICAL_ID } from "./config/superAdmin";
import { TABS, canAccessTab, getInitialActiveTab, ACTIVE_TAB_SESSION_KEY, SALES_ALLOWED_TABS } from "./config/tabs";
import { useAuth } from "./hooks/useAuth";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { useAntreanFoto } from "./hooks/useAntreanFoto";
import KesiapanLapangan from "./components/KesiapanLapangan";
import { useFirebaseConnected } from "./hooks/useFirebaseConnected";
import { SyncIndicator } from "./components/SyncIndicator";
import { useAppResumeReload } from "./hooks/useAppResumeReload";
import { usePresence } from "./hooks/usePresence";
import { kelompokkanPengguna, ringkasPresence, teksDiam } from "./lib/presenceHelpers";
import { useDB } from "./hooks/useDB";
import { periksaIsiFile, bungkusFileBackup } from "./lib/backupRestore";
import { BannerLisensi } from "./components/BannerLisensi";
import { PanelLisensi } from "./features/lisensi/PanelLisensi";
import { useLisensi } from "./hooks/useLisensi";
import { useTokoTerlewat } from "./features/dashboard/TokoTerlewat.jsx";
import { useAnalytics } from "./hooks/useAnalytics";
import { encodeEmailKey, decodeEmailKey, kontrolYearOf, autoUpgradeBaruToAktif, hitungPengajuanSales } from "./lib/dataHelpers";
import { downloadJSON, saveOrShareBlob } from "./lib/fileSave";
import { gdriveUploadJSON, gdriveDownloadJSON, gdriveDeleteFile, getGDriveAccessToken } from "./lib/googleDrive";
import { exportExcel, autoColumns } from "./lib/exportUtils";
import { fmt, fmtRp, genUniqueId } from "./lib/format";
import { LoginPage } from "./components/LoginPage";
import { HeaderMenu, useClampedMenuPosition } from "./components/ui/Menus";
import { Btn, Card, Modal, Badge, Input, SearchableSelect, ConfirmDelete } from "./components/ui/Primitives";
import { Dashboard } from "./features/dashboard/Dashboard";
import { Icon } from "./theme/icons.jsx";

// ✅ CODE-SPLITTING: sebelumnya ke-9 tab (termasuk TabKontrol 3.500+ baris,
// TabRekap, TabBagiHasil+NeracaKeuangan, dst) di-import statis di sini —
// artinya SEMUA kode tab, termasuk yang tidak bisa/tidak pernah dibuka user
// (mis. Sales tidak punya akses ke TabBagiHasil/TabPengguna/TabWilayah/
// TabRute/TabProduk sama sekali — lihat SALES_ALLOWED_TABS di config/tabs.js)
// tetap ikut di-download & di-parse di awal. Ini salah satu penyumbang utama
// bundle 2+ MB yang sebelumnya bikin build gagal (lihat maximumFileSizeToCacheInBytes).
// React.lazy() menunda pengambilan tiap tab sampai benar-benar dirender —
// tab yang tidak pernah diakses (karena role) tidak akan pernah ter-download
// sama sekali, dan tab yang boleh diakses dimuat paralel di background
// (bukan memblokir render pertama), bukan lagi bagian dari 1 bundle raksasa.
// Tab Toko tidak punya mode "semua wilayah" untuk non-Manajer.
const TANPA_WILAYAH = [];
const TAHUN_KOSONG = [];
// Kode tiap tab diunduh saat aplikasi senggang (tanpa dirender), supaya tetap bisa dibuka saat offline.
const MUAT_TAB = [
  () => import("./features/wilayah/TabWilayah"),
  () => import("./features/rute/TabRute"),
  () => import("./features/toko/TabToko"),
  () => import("./features/produk/TabProduk"),
  () => import("./features/kontrol/TabKontrol"),
  () => import("./features/rekap/TabRekap"),
  () => import("./features/bagihasil/TabBagiHasil"),
  () => import("./features/pengguna/TabPengguna"),
];
const TabWilayah   = lazy(() => import("./features/wilayah/TabWilayah").then(m => ({ default: m.TabWilayah })));
const TabRute      = lazy(() => import("./features/rute/TabRute").then(m => ({ default: m.TabRute })));
const TabToko      = lazy(() => import("./features/toko/TabToko").then(m => ({ default: m.TabToko })));
const TabProduk    = lazy(() => import("./features/produk/TabProduk").then(m => ({ default: m.TabProduk })));
const TabKontrol   = lazy(() => import("./features/kontrol/TabKontrol").then(m => ({ default: m.TabKontrol })));
const TabRekap     = lazy(() => import("./features/rekap/TabRekap").then(m => ({ default: m.TabRekap })));
const TabBagiHasil = lazy(() => import("./features/bagihasil/TabBagiHasil").then(m => ({ default: m.TabBagiHasil })));
const TabPengguna  = lazy(() => import("./features/pengguna/TabPengguna").then(m => ({ default: m.TabPengguna })));

// Fallback ringan selagi chunk tab sedang di-download (biasanya sangat
// singkat di koneksi normal, lebih terasa di sinyal lemah).
function TabLoadingFallback() {
  return (
    <div style={{ padding: 40, textAlign: "center", color: T.gray400 }}>
      Memuat…
    </div>
  );
}

export default function GWGSuperApp() {
  // Tombol refresh manual — versi PWA/browser punya gesture "tarik ke bawah
  // untuk refresh" bawaan Chrome, tapi WebView native (APK) tidak punya ini
  // sama sekali. Data sebenarnya sudah live-sync lewat Firebase real-time
  // listener, tapi kalau koneksi sempat putus-nyambung (sinyal lemah) dan
  // listener-nya tidak reconnect otomatis, tombol ini jadi jalan pintas
  // "muat ulang total" — setara reload halaman di browser.
  //
  // ✅ UPGRADE "floating nav button" style:
  //  - Bisa di-drag bebas (naik/turun, geser kiri/kanan).
  //  - Saat dilepas, otomatis snap ke tepi kiri atau kanan terdekat (seperti
  //    tombol navigasi assistive touch di HP Android).
  //  - Kalau tidak disentuh beberapa detik, ia "menyelinap" separuh badan ke
  //    luar layar (nempel di tepi, cuma nongol dikit) supaya tidak menutupi
  //    konten. Sentuh/geser sedikit → muncul lagi.
  //  - Posisi (sisi + tinggi) diingat lewat localStorage, jadi tidak balik
  //    ke pojok default tiap buka app.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return; // di web/PWA tidak perlu, sudah ada gesture bawaan
    if (document.getElementById("gwg-native-refresh-btn")) return;

    const SIZE = 48;            // diameter tombol
    const EDGE_GAP = 6;         // jarak dari tepi layar saat "muncul penuh"
    const PEEK = 14;            // sisa bagian yang masih kelihatan saat "sembunyi"
    const IDLE_MS = 2200;       // jeda tanpa sentuhan sebelum auto-sembunyi
    const DRAG_THRESHOLD = 6;   // px gerak minimum supaya dianggap "drag", bukan "tap"
    const STORAGE_KEY = "gwg-refresh-btn-pos";

    const headerH = 90;         // perkiraan tinggi header fixed, jangan sampai ketiban
    const bottomSafe = 96;      // perkiraan area aman di bawah (nav/tab bar)

    let side = "right";         // "left" | "right"
    let topY = window.innerHeight - 120;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && (saved.side === "left" || saved.side === "right") && typeof saved.topY === "number") {
        side = saved.side;
        topY = saved.topY;
      }
    } catch {}

    const clampTop = (y) => Math.min(
      Math.max(y, headerH),
      Math.max(headerH, window.innerHeight - SIZE - bottomSafe)
    );
    topY = clampTop(topY);

    const btn = document.createElement("button");
    btn.id = "gwg-native-refresh-btn";
    // ✅ Ikon disamakan dengan yang lain di app: sebelumnya pakai karakter
    // unicode "&#8635;" (gaya font, gerigi/kotak-kotak di sebagian WebView),
    // sekarang pakai SVG lucide "refresh-cw" — persis Icon.refresh yang
    // dipakai di seluruh UI (lihat theme/icons.jsx), jadi konsisten vector,
    // bukan glyph font.
    btn.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" ' +
      'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>' +
      '<path d="M3 3v5h5"/>' +
      '<path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/>' +
      '<path d="M16 16h5v5"/>' +
      "</svg>";
    btn.setAttribute("aria-label", "Muat ulang");
    // ✅ FIX WARNA: ikut T.green (= brand.primaryColor) supaya konsisten
    // dengan warna brand yang dipilih di Setup Wizard, bukan hijau hardcode.
    Object.assign(btn.style, {
      position: "fixed", top: "0px", left: "0px", zIndex: "99999",
      width: SIZE + "px", height: SIZE + "px", borderRadius: "50%", border: "none",
      background: T.green, color: "#fff",
      boxShadow: "0 2px 8px rgba(0,0,0,0.3)", display: "flex",
      alignItems: "center", justifyContent: "center",
      touchAction: "none", userSelect: "none", cursor: "grab",
      transition: "left 0.28s ease, top 0.15s ease, opacity 0.28s ease",
      willChange: "left, top",
    });
    document.body.appendChild(btn);

    let collapsed = false;
    let dragging = false;
    let pointerDown = false;
    let startX = 0, startY = 0, startLeft = 0, startTop = 0;
    let idleTimer = null;

    const expandedLeft = () => (side === "right" ? window.innerWidth - SIZE - EDGE_GAP : EDGE_GAP);
    const collapsedLeft = () => (side === "right" ? window.innerWidth - PEEK : -(SIZE - PEEK));

    const paint = ({ animate = true } = {}) => {
      btn.style.transition = animate
        ? "left 0.28s ease, top 0.15s ease, opacity 0.28s ease"
        : "none";
      btn.style.top = topY + "px";
      btn.style.left = (collapsed ? collapsedLeft() : expandedLeft()) + "px";
      btn.style.opacity = collapsed ? "0.55" : "1";
    };

    const savePos = () => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ side, topY })); } catch {}
    };

    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { collapsed = true; paint(); }, IDLE_MS);
    };

    const onPointerDown = (e) => {
      pointerDown = true;
      dragging = false;
      clearTimeout(idleTimer);
      btn.setPointerCapture?.(e.pointerId);
      startX = e.clientX; startY = e.clientY;
      startLeft = collapsed ? collapsedLeft() : expandedLeft();
      startTop = topY;
      btn.style.transition = "none";
      btn.style.cursor = "grabbing";
    };

    const onPointerMove = (e) => {
      if (!pointerDown) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        dragging = true;
        collapsed = false; // begitu mulai digeser, langsung tampil penuh
      }
      if (!dragging) return;
      let newLeft = startLeft + dx;
      let newTop = clampTop(startTop + dy);
      newLeft = Math.min(Math.max(newLeft, -(SIZE - PEEK)), window.innerWidth - PEEK);
      btn.style.left = newLeft + "px";
      btn.style.top = newTop + "px";
      topY = newTop;
    };

    const onPointerUp = (e) => {
      if (!pointerDown) return;
      pointerDown = false;
      btn.style.cursor = "grab";
      if (dragging) {
        // snap ke tepi terdekat berdasar posisi tengah tombol saat dilepas
        const centerX = e.clientX;
        side = centerX < window.innerWidth / 2 ? "left" : "right";
        collapsed = false;
        savePos();
        paint();
        resetIdleTimer();
      } else {
        // ini "tap", bukan drag
        if (collapsed) {
          // kalau lagi sembunyi, tap pertama cuma memunculkan lagi
          collapsed = false;
          paint();
          resetIdleTimer();
        } else {
          window.location.reload();
        }
      }
      dragging = false;
    };

    const onResize = () => {
      topY = clampTop(topY);
      paint({ animate: false });
    };

    btn.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("resize", onResize);

    paint({ animate: false });
    resetIdleTimer();

    return () => {
      clearTimeout(idleTimer);
      btn.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("resize", onResize);
      btn.remove();
    };
  }, []);

  const isOnline = useOnlineStatus();
  useEffect(() => {
    const id = setTimeout(() => MUAT_TAB.forEach(muat => muat().catch(() => {})), 2500);
    return () => clearTimeout(id);
  }, []);
  useAppResumeReload();
  const [activeTab, setActiveTab] = useState(getInitialActiveTab);
  // Simpan tab aktif ke sessionStorage setiap kali berubah, supaya refresh
  // (tombol header maupun refresh browser) tetap membuka tab yang sama.
  useEffect(() => {
    try { sessionStorage.setItem(ACTIVE_TAB_SESSION_KEY, activeTab); } catch {}
  }, [activeTab]);
  // Posisi scroll diingat per tab, supaya tidak terbawa ke tab lain.
  const posisiScrollRef = useRef({});
  const tabScrollRef = useRef(activeTab);
  useEffect(() => {
    const catat = () => { posisiScrollRef.current[tabScrollRef.current] = window.scrollY; };
    window.addEventListener("scroll", catat, { passive: true });
    return () => window.removeEventListener("scroll", catat);
  }, []);
  useLayoutEffect(() => {
    if (tabScrollRef.current === activeTab) return;
    tabScrollRef.current = activeTab;
    window.scrollTo(0, posisiScrollRef.current[activeTab] || 0);
  }, [activeTab]);
  // Revenue di header bisa disembunyikan (ikon mata) — mis. saat layar dilihat orang lain.
  // Pilihan diingat per perangkat; akses storage dibungkus try/catch (bisa gagal di WebView).
  const [revSembunyi, setRevSembunyi] = useState(() => { try { return localStorage.getItem("gwg_rev_sembunyi") === "1"; } catch { return false; } });
  const toggleRevSembunyi = () => setRevSembunyi(v => {
    const n = !v;
    try { localStorage.setItem("gwg_rev_sembunyi", n ? "1" : "0"); } catch { /* abaikan */ }
    return n;
  });
  const [showReset, setShowReset] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetStep, setResetStep] = useState(1); // 1 = alasan, 2 = konfirmasi ketik
  const [resetAlasan, setResetAlasan] = useState("");
  const [resetting, setResetting] = useState(false); // true selama Reset berjalan (cegah klik ganda)
  const [eksporLoading, setEksporLoading] = useState(false);
  const [eksporTick, setEksporTick] = useState(0); // memicu hitung ulang "hari sejak ekspor penuh terakhir"
  const [eksporBannerTutup, setEksporBannerTutup] = useState(false);
  const [showBackup, setShowBackup] = useState(false);
  const [backupList, setBackupList] = useState([]);
  const [backupLoading, setBackupLoading] = useState(false);
  const [backupCloudMsg, setBackupCloudMsg] = useState(null); // { ok, message } — hasil klik "Simpan Snapshot ke Cloud"
  const [restoring, setRestoring] = useState(false); // true selama proses tulis restore berjalan (cegah klik ganda + kasih indikator)
  const [unduhBackupKey, setUnduhBackupKey] = useState(null); // kunci backup yang isinya sedang diunduh dari cloud
  const [restoreTarget, setRestoreTarget] = useState(null); // snapshot yang mau direstore (perlu konfirmasi)
  const [restoreConfirmText, setRestoreConfirmText] = useState("");
  const [restoreFileError, setRestoreFileError] = useState(""); // error saat baca file backup lokal/Drive
  const restoreFileRef = useRef(null);
  const [migrating, setMigrating] = useState(false); // migrasi struktur kontrol → partisi tahun sedang berjalan
  const [migrationResult, setMigrationResult] = useState(null); // { ok, message } hasil migrasi terakhir
  const [migrateConfirmText, setMigrateConfirmText] = useState("");
  const [archivingYear, setArchivingYear] = useState(null); // tahun yang sedang diproses arsip
  const [archiveMsg, setArchiveMsg] = useState(null); // { ok, message } hasil aksi arsip terakhir
  const [archivingJurnalYear, setArchivingJurnalYear] = useState(null); // tahun jurnal yang sedang diproses arsip
  const [archiveJurnalMsg, setArchiveJurnalMsg] = useState(null); // { ok, message } hasil aksi arsip jurnal terakhir
  const [viewArchiveYear, setViewArchiveYear] = useState(null); // tahun yang sedang dibuka untuk dilihat (modal)
  const [viewArchiveData, setViewArchiveData] = useState(null); // { records, archivedAt, recordCount } | "loading" | null
  const [exportingArchiveYear, setExportingArchiveYear] = useState(null);
  const [deleteArchiveConfirmYear, setDeleteArchiveConfirmYear] = useState(null);
  const [deleteArchiveConfirmText, setDeleteArchiveConfirmText] = useState("");
  const [loginError, setLoginError] = useState("");
  // ✅ WHITE LABEL: konfigurasi brand (nama/logo/warna) dibaca sekali dari
  // localStorage — kalau ada perubahan lewat wizard, halaman di-reload penuh
  // (lihat SetupWizard.finish()), jadi tidak perlu re-read reaktif di sini.
  const brand = useMemo(() => loadAppConfig().brand, []);
  const brandLogo = useMemo(() => getBrandLogo(), []);
  const [showSetupWizard, setShowSetupWizard] = useState(false);
  const [showLisensi, setShowLisensi] = useState(false);
  useEffect(() => {
    document.title = `${brand.appName} — ${brand.companyName}`;
  }, [brand]);
  const [showActiveUsers, setShowActiveUsers] = useState(false);
  // Ref tombol "Pengguna Aktif" + posisi panel yang selalu di-clamp di dalam
  // viewport (pakai hook yang sama dengan HeaderMenu) supaya di HP tidak
  // pernah terpotong/keluar layar di sisi kiri seperti sebelumnya.
  const activeUsersRef = useRef(null);
  const activeUsersMenuStyle = useClampedMenuPosition(showActiveUsers, activeUsersRef, 260);
  useEffect(() => {
    const handler = (e) => { if (activeUsersRef.current && !activeUsersRef.current.contains(e.target)) setShowActiveUsers(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);
  // Header dibuat position:fixed (bukan sticky) supaya BENAR-BENAR diam di
  // atas layar walau di-scroll, apa pun konteks scroll container tempat app
  // ini di-embed (sticky bisa gagal kalau parent punya overflow sendiri).
  // Tinggi header diukur otomatis (beda-beda di mobile vs desktop) lalu
  // dipakai sebagai spacer supaya konten di bawahnya tidak ketutupan.
  //
  // Diukur berkali-kali (bukan cuma sekali saat mount) karena tinggi header
  // bisa berubah SETELAH render pertama akibat hal-hal yang di luar kendali
  // urutan render React: font web yang baru selesai dimuat, foto profil
  // Google (user.photoURL) yang baru selesai di-fetch dari jaringan, atau
  // address bar browser HP yang muncul/hilang saat discroll. ResizeObserver
  // menangani perubahan susulan secara real-time, sedangkan beberapa
  // pengukuran ulang di awal (rAF + timeout bertahap) menutup celah race
  // condition sebelum ResizeObserver sempat terpasang/bereaksi. Ditambah
  // buffer +4px supaya tidak pernah kurang 1px pun (konten tidak akan
  // pernah ketutupan/terpotong walau ada pembulatan sub-pixel).
  // Header dibuat position:fixed (bukan sticky) supaya BENAR-BENAR diam di
  // atas layar walau di-scroll, apa pun konteks scroll container tempat app
  // ini di-embed (sticky bisa gagal kalau parent punya overflow sendiri).
  // Tinggi header diukur otomatis (beda-beda di mobile vs desktop) lalu
  // dipakai sebagai spacer supaya konten di bawahnya tidak ketutupan.
  //
  // PENTING: pakai CALLBACK REF (bukan useRef + useLayoutEffect ber-deps [])
  // karena komponen ini punya beberapa "return" bersyarat SEBELUM header-nya
  // dirender (saat masih loading, dan saat user belum login — lihat
  // `if (loading) return ...` dan `if (!user) return <LoginPage/>` di bawah).
  // Kalau pakai useRef biasa, effect ber-deps [] akan telanjur jalan sekali
  // pada mount PERTAMA (saat itu header belum ada di DOM sama sekali karena
  // masih loading/login), lalu tidak akan pernah jalan lagi setelah header
  // beneran muncul — akibatnya tinggi header nyangkut di 0 dan header jadi
  // menutupi seluruh konten dari atas. Callback ref memicu ulang effect
  // pengukuran persis saat elemen header benar-benar mount ke DOM, jadi bug
  // ini tidak bisa terjadi lagi.
  const [headerEl, setHeaderEl] = useState(null);
  const headerRef = useCallback((node) => setHeaderEl(node), []);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [spacerReady, setSpacerReady] = useState(false);
  useLayoutEffect(() => {
    const el = headerEl;
    if (!el) return;
    // Selalu hitung tinggi PENUH, walau baris kedua sedang terlipat/beranimasi.
    const measure = () => {
      const lipat = el.querySelector(".gw-header-lipat");
      const isi = el.querySelector(".gw-header-stats");
      let terlipat = lipat && isi ? isi.offsetHeight - lipat.offsetHeight : 0;
      const tombol = el.querySelector(".gw-kesiapan-lipat");
      if (tombol) terlipat += tombol.firstElementChild.offsetHeight - tombol.offsetHeight;
      setHeaderHeight(Math.ceil(el.getBoundingClientRect().height + terlipat) + 4);
    };
    measure();
    const raf1 = requestAnimationFrame(() => { measure(); requestAnimationFrame(measure); });
    const t1 = setTimeout(measure, 150);
    const t2 = setTimeout(measure, 500);
    const t3 = setTimeout(() => { measure(); setSpacerReady(true); }, 700);
    if (document.fonts?.ready) document.fonts.ready.then(measure).catch(()=>{});
    window.addEventListener("load", measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("load", measure);
      cancelAnimationFrame(raf1);
      clearTimeout(t1); clearTimeout(t2); clearTimeout(t3);
    };
  }, [headerEl]);
  // Header meringkas saat di-scroll (khusus layar < 900px, lihat CSS .gw-ringkas).
  // Anti-kedip: spacer SELALU setinggi header penuh, jadi melipat/membuka header tidak
  // menggeser konten maupun posisi scroll. Ambang lipat (> 64px) dan buka (< 8px)
  // dibuat berjauhan supaya tidak bolak-balik di sekitar satu titik.
  const [ringkas, setRingkas] = useState(false);
  useEffect(() => {
    const cek = () => {
      const y = window.scrollY;
      if (y > 64) { setRingkas(true); setShowActiveUsers(false); }
      else if (y < 8) setRingkas(false);
    };
    cek();
    window.addEventListener("scroll", cek, { passive: true });
    return () => window.removeEventListener("scroll", cek);
  }, []);
  const { user, loading, fbReady, loginGoogle, logout } = useAuth();

  // ── SENTRALISASI BRANDING (lihat src/lib/remoteConfig.js) ──────────────
  // 1) Begitu Firebase siap (fbReady, TIDAK perlu login — branding harus
  //    kebaca di halaman Login juga), tarik gwg_data/_config dari server.
  //    Kalau beda dari cache localStorage, timpa cache & reload SEKALI
  //    supaya semua modul yang sudah kadung baca appConfig di awal ikut
  //    pakai nilai baru — sama seperti pola reload di SetupWizard.finish().
  //    Guard sessionStorage mencegah loop reload kalau karena suatu alasan
  //    remote tetap "beda" terus (mis. race saat penulisan gagal parsial).
  useEffect(() => {
    if (!fbReady) return;
    let cancelled = false;
    (async () => {
      try {
        const remote = await fetchRemoteConfig();
        if (cancelled) return;
        const local = loadAppConfig();
        const remoteBrandStr = remote.branding ? JSON.stringify(remote.branding) : null;
        const brandBeda = !!remote.branding && !samaIsi(local.brand, { ...local.brand, ...remote.branding });
        const superAdminBeda = remote.superAdminEmail && remote.superAdminEmail !== (local.superAdminEmail || "").toLowerCase();
        if (!brandBeda && !superAdminBeda) return;
        const guardKey = "gw_remote_config_synced_" + (remoteBrandStr || "") + (remote.superAdminEmail || "");
        if (sessionStorage.getItem(guardKey)) return; // sudah pernah coba sinkron nilai persis ini di sesi ini, jangan loop
        sessionStorage.setItem(guardKey, "1");
        saveAppConfig({
          ...(brandBeda ? { brand: remote.branding } : {}),
          ...(superAdminBeda ? { superAdminEmail: remote.superAdminEmail } : {}),
        });
        window.location.reload();
      } catch (e) {
        // Baca remote config gagal (mis. Rules belum diupdate ke v12 di
        // project ini, atau network) — diamkan, aplikasi tetap jalan pakai
        // cache localStorage seperti sebelumnya. Tidak fatal.
        console.warn("Gagal membaca remote config (branding/superAdminEmail):", e);
      }
    })();
    return () => { cancelled = true; };
  }, [fbReady]);

  // 2) Begitu ADA yang login DAN remote superAdminEmail belum pernah diisi
  //    sama sekali (bootstrap), sementara device ini secara lokal sudah
  //    tahu siapa superAdminEmail-nya (dari .env/Secrets atau wizard) DAN
  //    email itu cocok dengan akun yang baru login — klaim status Super
  //    Admin ke Firebase sekali, lalu ikut dorong branding lokal saat itu
  //    juga jadi branding resmi pertama di server. Ini SATU-SATUNYA jalur
  //    otomatis yang menulis ke _config — di luar kondisi ini (superAdmin
  //    sudah pernah diisi), Rules menolak tulisan dari akun yang bukan
  //    Super Admin, sengaja dibiarkan gagal diam (bukan tanggung jawab
  //    device biasa untuk mengklaim status ini).
  useEffect(() => {
    if (!fbReady || !user || !user.email) return;
    const local = loadAppConfig();
    const localSuperAdmin = (local.superAdminEmail || "").toLowerCase();
    if (!localSuperAdmin || localSuperAdmin !== user.email.toLowerCase()) return;
    let cancelled = false;
    (async () => {
      try {
        const remote = await fetchRemoteConfig();
        if (cancelled || remote.superAdminEmail) return; // sudah pernah diklaim orang lain/sebelumnya, jangan sentuh
        await bootstrapClaimSuperAdmin(localSuperAdmin);
        await pushRemoteBranding(local.brand);
        console.info("Bootstrap: superAdminEmail & branding awal berhasil di-set ke Firebase.");
      } catch (e) {
        console.warn("Bootstrap remote config gagal (kemungkinan Rules belum di-deploy):", e);
      }
    })();
    return () => { cancelled = true; };
  }, [fbReady, user]);

  const { db, addRecord: rawAddRecord, updateRecord: rawUpdateRecord, deleteRecord: rawDeleteRecord, resetDB: rawResetDB, save: rawSave, syncing, menungguSinkron, rincianSinkron, lastSync, lastSendOk, sendProgressAt, sendError, syncError, writeDenied, clearWriteDenied, retryDenied, discardDenied, exportDenied, kirimSekarang, getRingkasAntrean, pindahIdPengguna, eksporPenuh, pendingSync, cloudLoaded, dataStillSyncing, backupNow, listBackups, muatIsiBackup, restoreBackup, kemajuanRestore, deletedUsersRef, listDeletedUsers, restoreDeletedUser, loadedKontrolYears, availableKontrolYears, loadKontrolYear, runKontrolYearMigration, archivedKontrolYears, archiveKontrolYear, viewArchivedKontrolYear, exportArchivedKontrolYear, deleteArchivedKontrolYear, archivedKontrolAgregat, recalcArchivedYearAgregat, totalArsipPcsTerjual, seedDaftarAkunJikaKosong, postJurnal, voidJurnal, archiveJurnalTahun, archivedJurnalYears, alasanArsip, pulihkanArsip, exportArsipJurnal, cekJurnalTerarsip, arsipDihapus } = useDB(user);
  // Selama restore berjalan: cegah tab ditutup/di-refresh tanpa sadar.
  useEffect(() => {
    if (!kemajuanRestore) return;
    const tahan = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", tahan);
    return () => window.removeEventListener("beforeunload", tahan);
  }, [!!kemajuanRestore]);
  const fbConnected = useFirebaseConnected(user);
  const analytics = useAnalytics(db);
  const ukuran = ukuranTampilan(db);
  useEffect(() => { terapkanUkuran(ukuran); }, [ukuran]);

  // ── Bedakan "LOGIN ULANG" (baru masuk) vs "REFRESH" (reload halaman saat
  // sesi masih berjalan):
  // - Refresh (tombol refresh header ATAU refresh bawaan browser) memuat
  //   ulang seluruh halaman via window.location.reload(), lalu Firebase Auth
  //   otomatis memulihkan sesi yang sama. Dalam kasus ini status "loading"
  //   akan langsung berubah ke user yang SAMA tanpa pernah melewati kondisi
  //   "belum login" (halaman Login tidak pernah benar-benar tampil) →
  //   activeTab TETAP dipertahankan (diambil dari sessionStorage, lihat
  //   getInitialActiveTab di atas).
  // - Login ulang sesungguhnya (mis. baru buka aplikasi tanpa sesi tersimpan,
  //   atau logout lalu login lagi) akan benar-benar menampilkan halaman
  //   Login (user === null && loading === false) sebelum akhirnya login
  //   berhasil → transisi INI yang memicu reset otomatis ke tab Dashboard.
  //
  // ✅ FIX: onAuthStateChanged di useAuth kadang menembak DUA KALI saat
  // refresh — sekali dengan user=null (sebelum sesi tersimpan sempat
  // dipulihkan dari storage), lalu sekali lagi dengan user yang benar
  // begitu pemulihan selesai. Kedua callback ini seringkali TIDAK di-batch
  // React jadi 1 render (apalagi di tab yang lebih "berat" komputasinya,
  // mis. Bagi Hasil/Pajak/Neraca, yang mengubah timing render) — jadi
  // useEffect di bawah sempat betul-betul menganggap "user null" itu nyata
  // (ref di-set true), padahal cuma kedipan sesaat, BUKAN sungguh-sungguh
  // "sempat menampilkan halaman Login". Efeknya: activeTab ikut ke-reset ke
  // Dashboard walau ini cuma refresh biasa, bukan login ulang.
  // Solusinya: kondisi "!user" ditunda dulu (debounce singkat) sebelum
  // dianggap benar-benar logout/belum-login — kalau user yang valid datang
  // lagi sebelum jeda itu habis, penundaan dibatalkan dan dianggap tidak
  // pernah terjadi (murni kedipan restorasi sesi, bukan re-login).
  const pernahDiHalamanLoginRef = useRef(false);
  useEffect(() => {
    if (loading) return; // status auth belum pasti, jangan simpulkan apa-apa dulu
    if (!user) {
      const timer = setTimeout(() => { pernahDiHalamanLoginRef.current = true; }, 400);
      return () => clearTimeout(timer);
    } else if (pernahDiHalamanLoginRef.current) {
      pernahDiHalamanLoginRef.current = false;
      setActiveTab("dashboard");
      try { sessionStorage.setItem(ACTIVE_TAB_SESSION_KEY, "dashboard"); } catch {}
    }
  }, [user, loading]);

  // ── Mobile-friendly: pastikan viewport meta tag benar agar tampilan tidak
  // ter-zoom-out/kepotong saat dibuka dari HP (banyak host page lupa setting ini).
  useEffect(() => {
    let vp = document.querySelector('meta[name="viewport"]');
    if (!vp) {
      vp = document.createElement("meta");
      vp.name = "viewport";
      document.head.appendChild(vp);
    }
    vp.content = "width=device-width, initial-scale=1, viewport-fit=cover";
  }, []);

  // ── Mobile-friendly: pasang sekali class CSS responsif global, dipakai
  // oleh header, tab nav, dan grid form 2-kolom di seluruh aplikasi supaya
  // otomatis menumpuk jadi 1 kolom di layar HP (≤640px) tanpa perlu
  // menulis ulang setiap form satu per satu.
  useEffect(() => {
    if (document.getElementById("gw-responsive-style")) return;
    const style = document.createElement("style");
    style.id = "gw-responsive-style";
    style.textContent = `
      * { box-sizing: border-box; }
      /* Cegah scroll horizontal "hantu" di HP — kalau ada elemen (mis. panel
         dropdown) yang secara tak sengaja melebar keluar viewport, ini
         memastikan halaman tetap tidak bisa digeser ke samping sehingga
         kontennya tidak pernah terpotong/hilang di sisi kiri layar. */
      html, body { max-width: 100vw; overflow-x: hidden; }

      /* ✅ Titik kecil berkedip dipakai di header (Rev:) & StatCard untuk
         menandai angka yang masih disinkronkan di latar belakang. */
      @keyframes gw-spin { to { transform: rotate(360deg); } }
      .gw-spin { animation: gw-spin 1s linear infinite; }
      @keyframes gw-pulse { 0%,100% { opacity:1; transform:scale(1); } 50% { opacity:.35; transform:scale(1.3); } }

      /* Header ringkas: HP = 2 baris (baris kedua melipat saat scroll), layar lebar = 1 baris. */
      .gw-header { padding-top: env(safe-area-inset-top, 0px); }
      .gw-header-top { display: grid; grid-template-columns: minmax(0,1fr) auto; grid-template-areas: "brand aksi" "lipat lipat"; align-items: center; column-gap: 8px; }
      .gw-header-brand { grid-area: brand; display: flex; align-items: center; gap: 10px; min-width: 0; min-height: 52px; }
      .gw-header-actions { grid-area: aksi; display: flex; align-items: center; gap: 6px; }
      .gw-header-title { font-size: clamp(14px, 4vw, 18px); line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .gw-header-subtitle { display: flex; align-items: center; gap: 6px; font-size: 10px; color: rgba(255,255,255,.7); white-space: nowrap; }
      .gw-header-tagline { text-transform: uppercase; letter-spacing: .08em; overflow: hidden; text-overflow: ellipsis; }
      .gw-header-lipat { grid-area: lipat; display: grid; grid-template-rows: 1fr; transition: grid-template-rows .2s ease, opacity .2s ease, visibility .2s; }
      .gw-kesiapan-lipat { display: grid; grid-template-rows: 1fr; transition: grid-template-rows .2s ease, opacity .2s ease, visibility .2s; }
      .gw-kesiapan-isi { min-height: 0; overflow: hidden; align-self: start; }
      .gw-header-stats { min-height: 0; overflow: hidden; align-self: start; display: flex; align-items: center; gap: 6px; padding-bottom: 8px; }
      .gw-header-revenue { min-height: 32px; padding: 0 10px !important; }
      .gw-header-activeusers button, .gw-header-stats > button { height: 32px; }
      .gw-header-userinfo { margin-left: auto; }
      @media (max-width: 899px) {
        .gw-ringkas .gw-kesiapan-lipat { grid-template-rows: 0fr; opacity: 0; visibility: hidden; }
        .gw-ringkas .gw-header-lipat { grid-template-rows: 0fr; opacity: 0; visibility: hidden; }
      }
      @media (min-width: 900px) {
        .gw-header-top { grid-template-columns: minmax(0,1fr) auto auto; grid-template-areas: "brand lipat aksi"; }
        .gw-header-brand { min-height: 56px; }
        .gw-header-stats { padding-bottom: 0; }
      }
      @media (prefers-reduced-motion: reduce) { .gw-header-lipat { transition: none; } }

      /* ✅ Grid kartu ringkasan (semua tab): kolom minimal cukup lebar agar
         angka Rupiah tidak turun baris; auto-fit membuat kartu mengisi
         seluruh lebar baris (tidak menyisakan kolom kosong di desktop). */
      .gw-stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 12px; margin-bottom: 16px; }
      /* Judul kolom semua tab: tanpa huruf kapital semua */
      /* Kontrol isian & tombol seragam di semua tab */
      .gw-content select, .gw-content input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]), .gw-content textarea { border-radius: 10px !important; min-height: 36px; }
      .gw-content button { transition: filter .15s, box-shadow .15s; }
      .gw-content button:not(:disabled):hover { filter: brightness(.96); }
      .gw-content :is(button, select, input, textarea):focus-visible { outline: 2px solid #6366F1; outline-offset: 2px; }
      /* Umpan balik ketukan */
      button { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
      button:not(:disabled):active, .gw-content button:not(:disabled):active { transform: scale(.97); filter: brightness(.9); }
      .gw-bottomnav { display: none; }
      .gw-content th { text-transform: none !important; letter-spacing: 0 !important; }
      .gw-content th, .gw-content td { font-variant-numeric: tabular-nums; }
      .gw-statcard { container-type: inline-size; min-width: 0; }
      .gw-statcard-label { white-space: normal; line-height: 1.25; }
      /* Angka mengecil mengikuti lebar kartu & tidak pernah terpecah baris */
      .gw-statcard-value { font-size: clamp(15px, 8.5cqw, 26px) !important; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
      @media (min-width: 641px) { .gw-statcard-icon { width: 36px !important; height: 36px !important; } }

      @media (max-width: 640px) {
        .gw-header-tagline { display: none; }
        .gw-grid2, .gw-grid3 { grid-template-columns: 1fr !important; }
        .gw-dash-stats, .gw-stat-grid { grid-template-columns: repeat(2, minmax(0,1fr)) !important; gap: 8px !important; }
        .gw-statcard { padding: 12px !important; }
        .gw-statcard-value { font-size: clamp(13px, 9cqw, 19px) !important; }
        .gw-statcard-label { font-size: 9.5px !important; }
        .gw-modal-body { padding: 16px !important; }
        .gw-modal-header { padding: 14px 16px !important; }
        .gw-content { padding: 14px 10px calc(76px + env(safe-area-inset-bottom, 0px)) !important; }
        table { font-size: 12.5px !important; }
        /* Area sentuh & teks isian; 16px mencegah zoom otomatis saat fokus */
        :is(.gw-content, [data-gw-modal]) button { min-height: var(--gw-tombol, 36px); }
        :is(.gw-content, [data-gw-modal]) :is(select, textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"])) { font-size: var(--gw-teks-isian, 16px) !important; min-height: var(--gw-isian, 40px); }
        .gw-bottomnav { display: flex; position: fixed; left: 0; right: 0; bottom: 0; z-index: 90; padding-bottom: env(safe-area-inset-bottom, 0px); }
        body:has(input:not([type="checkbox"]):not([type="radio"]):focus, textarea:focus) .gw-bottomnav { display: none; }
      }
      @media (max-width: 400px) {
        .gw-hide-xs { display: none !important; }
        .gw-dash-stats, .gw-stat-grid { grid-template-columns: repeat(2, minmax(0,1fr)) !important; gap: 6px !important; }
        .gw-statcard { padding: 10px !important; }
        .gw-statcard-value { font-size: clamp(12px, 9cqw, 17px) !important; }
      }
    `;
    document.head.appendChild(style);
  }, []);


  useEffect(() => {
    let link = document.querySelector("link[rel~='icon']");
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    link.href = brandLogo;
    link.type = "image/png";
  }, []);

  // Buka modal backup & langsung muat daftar backup cloud (kalau ada)
  const openBackupModal = useCallback(async () => {
    setShowBackup(true);
    setBackupLoading(true);
    try { setBackupList(await listBackups()); }
    catch (e) { setBackupList([]); setBackupCloudMsg({ ok: false, message: `Gagal memuat daftar backup: ${e?.message || e}` }); }
    setBackupLoading(false);
  }, [listBackups]);

  // ── PULIHKAN DARI FILE BACKUP (.json) ────────────────────────────────────
  // Menangani 2 sumber file yang sebelumnya TIDAK BISA dipulihkan langsung
  // dari dalam aplikasi: (1) file .json yang diunduh ke perangkat lewat
  // tombol "Unduh Backup Sekarang" / "Backup Cepat", dan (2) file yang
  // sebelumnya diunggah ke Google Drive lalu diunduh ulang oleh user (karena
  // Drive API tidak menyediakan restore langsung tanpa Google Picker). Kedua
  // sumber ini formatnya sama-sama file JSON, jadi cukup satu tombol upload
  // file untuk menangani keduanya — tidak perlu integrasi Drive Picker terpisah.
  function handleRestoreFileChange(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setRestoreFileError("");
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        // Terima 2 bentuk file: snapshot lengkap { ts, reason, data:{...} }
        // (hasil "Unduh Backup Sekarang"/"Backup Cepat"/"Simpan Snapshot ke Cloud"),
        // ATAU objek database mentah langsung { wilayah:[...], toko:[...], ... }.
        const looksLikeSnapshot = parsed && typeof parsed === "object" && parsed.data && typeof parsed.data === "object";
        const looksLikeRawDb = parsed && typeof parsed === "object" &&
          ["wilayah","rute","toko","produk","kontrol","pengguna"].some(k => Array.isArray(parsed[k]));
        if (!looksLikeSnapshot && !looksLikeRawDb) {
          setRestoreFileError(`File tidak dikenali sebagai backup ${loadAppConfig().brand.appName || "App"} yang valid (format JSON tidak sesuai).`);
          return;
        }
        const snapshot = bungkusFileBackup(parsed, file.name);
        const cek = periksaIsiFile(snapshot.data);
        if (!cek.ok) {
          setRestoreFileError(cek.rusak.length
            ? `File ditolak, tabel berikut rusak: ${cek.rusak.join(", ")}. Data tidak diubah.`
            : "File ditolak: tidak ada data yang bisa dipulihkan. Data tidak diubah.");
          return;
        }
        // Reuse alur konfirmasi yang sama dengan restore dari Riwayat Backup Cloud
        setRestoreTarget({ ...snapshot, data: cek.data, tidakAda: cek.tidakAda, dariFile: true });
        setRestoreConfirmText("");
      } catch (err) {
        setRestoreFileError("Gagal membaca file: " + err.message + ". Pastikan file adalah backup .json yang valid dan tidak rusak.");
      }
    };
    reader.onerror = () => setRestoreFileError("Gagal membaca file dari perangkat.");
    reader.readAsText(file);
  }

  // ── GOOGLE DRIVE UPLOAD ─────────────────────────────────────────────────
  // Menggunakan Google Drive REST API v3 (multipart upload) dengan OAuth2
  // access token yang diperoleh dari Firebase Auth (provider Google).
  // Tidak memerlukan gapi.js / Google Identity Services terpisah —
  // token Firebase sudah cukup untuk Drive API selama scope drive.file
  // dikonfigurasi di Firebase Console → Authentication → Google provider.
  //
  // ⚠ SYARAT: Di Google Cloud Console, aktifkan "Google Drive API" untuk
  //   project Firebase Anda, dan tambahkan scope
  //   "https://www.googleapis.com/auth/drive.file" ke OAuth consent screen.
  //   Tanpa langkah ini, upload akan gagal dengan error 403/insufficientScope.
  // ────────────────────────────────────────────────────────────────────────
  const [gDriveLoading, setGDriveLoading] = useState(false);
  const [gDriveMsg, setGDriveMsg] = useState(null); // { ok: bool, text: string }

  const uploadToGDrive = useCallback(async () => {
    if (!user) { alert("Login dengan Google terlebih dahulu."); return; }
    setGDriveLoading(true);
    setGDriveMsg(null);
    try {
      await getGDriveAccessToken(); // minta izin dulu, selagi masih dekat dengan ketukan tombol
      const ekspor = await eksporPenuh();
      if (!ekspor?.ok) throw new Error(ekspor?.message || "gagal membaca data dari server");
      const ts = ekspor.snapshot.ts;
      const filename = `gwg_backup_${ts.slice(0,19).replace(/[:T]/g,"-")}.json`;
      const fileData = await gdriveUploadJSON(
        filename,
        { ...ekspor.snapshot, reason: "gdrive-manual" },
        `${loadAppConfig().brand.appName || "App"} backup - ${ts}`
      );
      const viewLink = fileData.webViewLink || `https://drive.google.com/file/d/${fileData.id}/view`;
      setGDriveMsg({
        ok: true,
        text: `Berhasil diunggah ke Google Drive! File: "${fileData.name}"`,
        link: viewLink,
      });
    } catch (e) {
      console.error("GDrive upload error:", e);
      setGDriveMsg({ ok: false, text: `Gagal upload ke Google Drive: ${e.message}` });
    } finally {
      setGDriveLoading(false);
    }
  }, [user, db, eksporPenuh]);

  // Cari role user yang login berdasarkan email di tabel pengguna
  // Tanya server apa yang benar-benar boleh diakses akun ini (lihat useAksesServer).
  const akses = useAksesServer(user, fbReady);
  // Lisensi langganan (hanya tampilan; penegaknya Firebase Rules v32). Lihat lib/lisensi.js.
  const lisensi = useLisensi(user, fbReady);

  const currentUserRecord = user
    ? (db.pengguna.find(p => p.email?.toLowerCase() === user.email?.toLowerCase())
        || (akses.status === "terbatas" ? akses.barisSendiri : undefined))
    : null;

  // ✅ SELF-HEAL SUPER ADMIN: sebelumnya, UI (variabel userRole di bawah)
  // SELALU menganggap email Super Admin sebagai "Admin", TANPA PERNAH
  // memperbaiki baris pengguna-nya di Firebase kalau baris itu sudah
  // terlanjur tersimpan dengan role lain (mis. "Viewer" — kejadian umum
  // kalau akun ini login PERTAMA KALI sebelum email Super Admin diisi lewat
  // Setup Wizard, atau rolenya sempat berubah lewat cara lain). Akibatnya:
  // tampilan menunjukkan akses penuh (tombol Tambah, dst tidak disembunyikan),
  // tapi Firebase Security Rules menolak tulisannya karena rules membaca
  // role SEBENARNYA dari database (bukan status "Admin sementara" di memori
  // React ini) — muncul sebagai banner "gagal, tidak punya akses" walau
  // secara UI kelihatan sudah Admin. Efek ini menyamakan baris pengguna di
  // database dengan status Super Admin yang seharusnya, begitu terdeteksi
  // beda, supaya rules & UI selalu konsisten. Pakai rawUpdateRecord (bukan
  // updateRecord yang dibungkus guard isViewer) karena baris lama justru
  // BISA berrole Viewer — itulah yang sedang diperbaiki di sini.
  const superAdminHealDone = useRef(false);
  useEffect(() => {
    if (!user || !cloudLoaded || superAdminHealDone.current) return;
    if (!isSuperAdminEmail(user.email)) return;
    if (!currentUserRecord) return; // belum terdaftar sama sekali → biarkan alur auto-daftar di atas yang menangani
    if (currentUserRecord.role === "Admin") return; // sudah benar, tidak perlu apa-apa
    superAdminHealDone.current = true;
    rawUpdateRecord("pengguna", currentUserRecord.id, { role: "Admin" });
  }, [user, cloudLoaded, currentUserRecord, rawUpdateRecord]);

  // Daftar pengguna yang sedang aktif (real-time, per sesi/perangkat).
  const activeUsers = usePresence(user, currentUserRecord);

  // Daftar pengguna aktif yang SUDAH DIFILTER & DIKELOMPOKKAN untuk ditampilkan:
  // 1) FILTER: sembunyikan sesi milik email yang TIDAK/TIDAK LAGI ada di tabel
  //    pengguna (misalnya sudah dihapus/diblokir Admin). Login Firebase Auth
  //    di perangkat orang itu tidak otomatis putus saat baris pengguna-nya
  //    dihapus, jadi tanpa filter ini dia tetap terlihat "aktif" selama tab
  //    browser-nya masih terbuka.
  // 2) KELOMPOKKAN: satu email yang membuka beberapa sesi/tab/perangkat
  //    digabung jadi SATU baris (dengan jumlah sesi), supaya tidak terlihat
  //    seperti "pengguna dobel" di panel — sebelumnya tiap sesi ditampilkan
  //    sebagai baris terpisah walau namanya sama persis.
  // Satu akun = satu baris (jumlah sesi di dropdown). "Dipakai" = ada sesi yang masih berdetak
  // (lib/presenceHelpers.js); akun yang hanya terhubung di latar belakang dihitung "diam".
  const visibleActiveUsers = useMemo(() => {
    const registeredEmails = new Set((db.pengguna||[]).map(p => p.email?.toLowerCase()).filter(Boolean));
    const semua = kelompokkanPengguna(activeUsers, registeredEmails); // email tidak terdaftar/diblokir disembunyikan
    // Super Admin tidak muncul di daftar "Pengguna Terhubung" milik pengguna lain (kecuali dirinya sendiri yang melihat).
    return isSuperAdminEmail(user?.email) ? semua : semua.filter(a => !isSuperAdminEmail(a.email));
  }, [activeUsers, db.pengguna, user]);
  const presenceRingkas = ringkasPresence(visibleActiveUsers);

  // BOOTSTRAP ADMIN & AUTO-DAFTAR PENGGUNA BARU:
  // 1) Jika tabel pengguna masih kosong, orang yang login sekarang PERMANEN
  //    didaftarkan sebagai Admin (bukan cuma status sementara di memori).
  //    Tanpa auto-simpan ini, status Admin hanya berlaku selama tabel kosong —
  //    begitu ada baris lain (atau baris ini terhapus), tidak ada lagi cara
  //    membuat Admin baru karena semua orang jatuh ke default "Sales" dan
  //    terkunci dari tab Pengguna untuk memperbaikinya.
  // 2) Jika tabel SUDAH berisi data tapi email akun yang login belum ada di
  //    tabel pengguna sama sekali (kasus: orang lain login dari perangkat
  //    baru/akun Google baru), akun itu otomatis didaftarkan dengan role
  //    "Viewer" (role paling rendah/aman secara default — hanya bisa melihat,
  //    tidak bisa mengubah data apa pun). Dengan ini, Admin
  //    tinggal membuka tab Pengguna dan mengubah role-nya lewat tabel — tidak
  //    perlu lagi mengetik manual nama & email orang tersebut.
  const bootstrapDone = useRef(false);
  const bootstrapJadiAdmin = useRef(false); // true hanya jika bootstrap ini untuk Admin pertama (tabel kosong)
  const autoDaftarSet = useRef(new Set()); // cegah auto-daftar dobel untuk email yang sama selagi addRecord belum sinkron
  useEffect(() => {
    if (!user || !cloudLoaded) return;
    // PENTING: jangan jalankan pengecekan ini sebelum data dari Firebase (cloud)
    // benar-benar selesai diterima minimal sekali. Tanpa penundaan ini, dua
    // perangkat yang login hampir bersamaan bisa SAMA-SAMA melihat db.pengguna
    // masih kosong (karena keduanya masih memakai data lokal/awal sebelum
    // snapshot cloud turun) dan masing-masing menambahkan dirinya sendiri
    // sebagai Admin baru → muncul 2 baris Admin di satu perangkat dan baris
    // yang berbeda di perangkat lain, padahal harusnya satu data yang sama.
    if (currentUserRecord) return; // sudah terdaftar, tidak perlu apa-apa
    if (akses.status === "cek") return; // tunggu jawaban server dulu

    // Akun yang tidak boleh membaca daftar pengguna TIDAK bisa tahu apakah
    // tabelnya kosong. Dulu ini dikira "kosong" → mencoba membuat Admin →
    // ditolak → anggota baru tidak pernah muncul di tab Pengguna.
    if (akses.status === "terbatas" && !isSuperAdminEmail(user.email)) {
      const key = user.email?.toLowerCase();
      if (!key || autoDaftarSet.current.has(key)) return;
      autoDaftarSet.current.add(key);
      rawAddRecord("pengguna", {
        id: "U_" + encodeEmailKey(key),
        nama: user.displayName || user.email,
        email: user.email,
        role: "Viewer",
        wilayahId: "",
      });
      return;
    }


    const tabelMasihKosong = (db.pengguna||[]).length === 0;
    const emailKey = user.email?.toLowerCase();
    if (!emailKey || autoDaftarSet.current.has(emailKey)) return;

    // CEK BLACKLIST: jika email ini sudah pernah dihapus oleh Admin,
    // JANGAN daftarkan ulang secara otomatis. Pengguna harus didaftarkan
    // manual oleh Admin. Cek dari Firebase (realtime) dan localStorage (offline).
    const encodedKey = encodeEmailKey(emailKey);
    const isDeletedInFirebase = !!(deletedUsersRef.current[encodedKey]);
    const isDeletedInLocal = (() => {
      try {
        const localDeleted = JSON.parse(localStorage.getItem("gwg_deletedUsers") || "{}");
        return !!(localDeleted[encodedKey]);
      } catch { return false; }
    })();
    if (isDeletedInFirebase || isDeletedInLocal) return; // akun ini sudah dihapus admin, skip auto-register

    if (tabelMasihKosong && !bootstrapDone.current) {
      bootstrapDone.current = true; // cegah panggilan ganda selama addRecord belum sinkron
      bootstrapJadiAdmin.current = true;
      autoDaftarSet.current.add(emailKey);
      // PENTING: ID dibuat DETERMINISTIK dari email (bukan genUniqueId acak).
      // Kalau dua perangkat sama-sama race di sini, keduanya akan menghasilkan
      // ID yang SAMA PERSIS dan menulis ke path Firebase yang sama pula →
      // tulisan kedua hanya menimpa (overwrite) tulisan pertama, TIDAK membuat
      // baris baru. Ini yang mencegah "akun muncul 2x di tabel pengguna".
      rawAddRecord("pengguna", {
        id: "U_" + encodeEmailKey(emailKey),
        nama: user.displayName || user.email,
        email: user.email,
        role: "Admin",
        wilayahId: "",
      });
    } else if (!tabelMasihKosong) {
      // Akun baru yang belum pernah login sebelumnya → daftarkan otomatis
      // sebagai Viewer (role paling rendah, hanya bisa melihat — TIDAK bisa
      // mengubah data apa pun) supaya aman secara default. Admin yang harus
      // menaikkan role-nya secara manual lewat tab Pengguna jika perlu.
      // Kecuali jika emailnya cocok dengan SUPER_ADMIN_EMAIL → langsung Admin.
      autoDaftarSet.current.add(emailKey);
      // Sama seperti bootstrap Admin di atas: ID deterministik dari email
      // supaya race antar-perangkat menimpa path yang sama, bukan bikin
      // baris duplikat.
      rawAddRecord("pengguna", {
        id: "U_" + encodeEmailKey(emailKey),
        nama: user.displayName || user.email,
        email: user.email,
        role: isSuperAdminEmail(user.email) ? "Admin" : "Viewer",
        wilayahId: "",
      });
    }
  }, [user, db.pengguna, currentUserRecord, rawAddRecord, cloudLoaded, akses.status]);

  // Selama proses penyimpanan baris Admin pertama di atas belum selesai (delay
  // sinkron Firebase/localStorage), tetap anggap pengguna ini Admin agar tidak
  // ada momen "jatuh ke Sales" sesaat sebelum baris tersimpan. Khusus untuk
  // skenario tabel kosong (Admin pertama) — BUKAN untuk akun yang auto-terdaftar
  // sebagai Viewer, supaya akun baru itu tidak salah dapat akses Admin sementara.
  const isBootstrapAdmin = (db.pengguna||[]).length === 0 || (bootstrapJadiAdmin.current && !currentUserRecord);

  // JALUR DARURAT ANTI-DEADLOCK: jika tabel pengguna SUDAH berisi data, tapi
  // TIDAK ADA satupun baris dengan role "Admin" (misalnya baris Admin pertama
  // sempat terhapus/hilang), sistem akan terkunci selamanya karena tab Pengguna
  // cuma bisa dibuka Admin — tidak ada Admin berarti tidak ada yang bisa
  // memperbaikinya lagi. Untuk mencegah hal ini, siapapun yang login saat
  // kondisi ini terjadi otomatis diberi akses Admin sementara, supaya dia bisa
  // membuka tab Pengguna dan menetapkan ulang Admin yang benar.
  const tidakAdaAdminSamaSekali = (db.pengguna||[]).length > 0 && !(db.pengguna||[]).some(p => p.role === "Admin");
  // Hanya akun yang terbukti boleh membaca SELURUH daftar pengguna yang boleh menyimpulkan
  // "tidak ada Admin". Sales hanya memegang barisnya sendiri, juga saat offline.
  const isEmergencyAdmin = akses.status === "penuh" && tidakAdaAdminSamaSekali;

  // PENTING: jika sistem sedang dalam kondisi darurat (bootstrap atau tidak ada
  // Admin sama sekali), status Admin sementara ini HARUS menang meskipun baris
  // pengguna ini sudah tercatat sebagai "Sales" di tabel — karena itulah skenario
  // deadlock yang sebenarnya terjadi (akun pertama sempat tercatat/jatuh jadi
  // Sales, sehingga currentUserRecord?.role akan selalu "Sales" dan tidak pernah
  // memberi kesempatan perbaikan). Role Admin/Manajer yang SUDAH tercatat tetap
  // dihormati dan tidak pernah diturunkan oleh logika ini.
  const daruratAktif = akses.status === "penuh" && (isBootstrapAdmin || isEmergencyAdmin);
  const userRole = isSuperAdminEmail(user?.email)
    ? "Admin" // SUPER ADMIN: selalu Admin, tidak peduli apa yang tercatat di tabel
    : (daruratAktif && currentUserRecord?.role !== "Admin" && currentUserRecord?.role !== "Manajer")
    ? "Admin"
    : (currentUserRecord?.role || "Viewer"); // default Viewer (paling aman) jika tidak ditemukan & tidak darurat
  const isAdmin = userRole === "Admin";
  const isManajer = userRole === "Manajer" || isAdmin;

  // Tahun kontrol yang ada di cloud tapi belum dimuat (useDB hanya memuat tahun berjalan otomatis).
  // Admin/Manajer: Januari-Maret tahun sebelumnya ikut dimuat otomatis (tutup buku / rekap akhir tahun).
  const tahunBelumDimuatSemua = useMemo(
    () => tahunBelumDimuat(availableKontrolYears, loadedKontrolYears, archivedKontrolYears),
    [availableKontrolYears, loadedKontrolYears, archivedKontrolYears]);
  const tahunOtomatis = tahunSebelumnyaOtomatis({
    isManajer, available: availableKontrolYears, loaded: loadedKontrolYears, archived: archivedKontrolYears });
  useEffect(() => { if (tahunOtomatis) loadKontrolYear(tahunOtomatis); }, [tahunOtomatis, loadKontrolYear]);
  const tahunBelumDimuatDashboard = (isManajer && new Date().getMonth() + 1 <= BULAN_AKHIR_MUAT_TAHUN_SEBELUMNYA)
    ? tahunBelumDimuatSemua : TAHUN_KOSONG;
  // Toko terlewat di rute (hanya dihitung untuk Admin/Manajer): dipakai banner dan kartu Dashboard.
  const terlewat = useTokoTerlewat(db, isManajer);
  // Wilayah yang boleh dilihat: null = semua (Admin/Manajer, dan Viewer tanpa wilayah); Sales selalu
  // dibatasi ke daftar wilayahnya, [] = belum diatur. Di-memo karena dipakai sebagai props tab ber-React.memo.
  const salesWilayahIds = useMemo(() => {
    if (isManajer) return null;
    const ids = wilayahPengguna(currentUserRecord);
    return userRole === "Sales" || ids.length ? ids : null;
  }, [isManajer, userRole, currentUserRecord]);
  const isUserSuperAdmin = isSuperAdminEmail(user?.email);
  // Langganan berakhir → semua pengguna selain Super Admin jadi baca-saja lewat guard Viewer yang sama.
  const bacaSaja = !isUserSuperAdmin && lisensi.terblokir;
  const isViewer = userRole === "Viewer" || bacaSaja; // Viewer: hanya bisa melihat, tidak bisa mengubah data apa pun

  // ✅ Notifikasi header: jumlah pengajuan Sales yang menunggu keputusan
  // (Admin/Manajer saja). Banner aslinya tetap HANYA di tab Kontrol; ikon di
  // header cuma pemberi tahu + jalan pintas ke banner itu. Diletakkan sebelum
  // return bersyarat di bawah supaya urutan hook tetap konstan.
  const pengajuanSales = useMemo(
    () => (isManajer ? hitungPengajuanSales(db) : null),
    [isManajer, db.penyesuaian, db.kontrol, db.penarikanToko]
  );
  const bukaPengajuanSales = useCallback(() => {
    setActiveTab("kontrol");
    const sorot = (sisa) => {
      const el = document.querySelector("[data-pengajuan-sales]");
      if (!el) { if (sisa > 0) setTimeout(() => sorot(sisa - 1), 150); return; }
      el.style.scrollMarginTop = (headerHeight + 12) + "px";
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      try {
        el.animate(
          [{ boxShadow: "0 0 0 0 rgba(245,158,11,0)" }, { boxShadow: "0 0 0 4px rgba(245,158,11,.65)" }, { boxShadow: "0 0 0 0 rgba(245,158,11,0)" }],
          { duration: 1200, iterations: 2 }
        );
      } catch { /* browser tanpa Web Animations: cukup scroll */ }
    };
    setTimeout(() => sorot(20), 150);
  }, [headerHeight]);

  // ✅ FASE 1 DOUBLE-ENTRY ACCOUNTING: seed Chart of Accounts default HANYA
  // sekali, kalau `daftarAkun` memang masih kosong (instalasi baru/belum
  // pernah diinisialisasi) — digerbangi isAdmin di sisi pemanggil ini
  // (useDB sendiri tidak tahu role user login), dengan Firebase Rules
  // sebagai penjaga terakhir. Lihat seedDaftarAkunJikaKosong() di useDB.js.
  useEffect(() => {
    if (isAdmin && cloudLoaded && db.daftarAkun && Object.keys(db.daftarAkun).length === 0) {
      seedDaftarAkunJikaKosong();
    }
  }, [isAdmin, cloudLoaded, db.daftarAkun, seedDaftarAkunJikaKosong]);


  // GUARD VIEWER: bungkus semua fungsi penulis data supaya Viewer benar-benar
  // tidak bisa mengubah database apa pun — dicek terpusat di sini, bukan
  // cuma disembunyikan di UI, supaya tidak bisa "ditembus" lewat tab manapun.
  const tolakViewer = useCallback(() => {
    alert(bacaSaja
      ? "Langganan berakhir, aplikasi dalam mode baca-saja. Data tidak bisa ditambah atau diubah sampai langganan diperpanjang."
      : "Anda login sebagai Viewer (hanya bisa melihat). Hubungi Admin untuk menaikkan akses Anda jika perlu mengubah data.");
  }, [bacaSaja]);
  // ✅ CODE-SPLITTING/MEMO: dibungkus useCallback (sebelumnya arrow function
  // biasa, ganti referensi setiap kali GWGSuperApp re-render). Ini WAJIB
  // supaya React.memo() di komponen-komponen Tab (lihat features/*/Tab*.jsx)
  // benar-benar berefek — kalau fungsi ini terus berganti referensi, memo
  // akan selalu menganggap props "berubah" dan tetap re-render semuanya,
  // sia-sia. isViewer sengaja jadi dependency karena guard-nya bergantung itu.
  const addRecord    = useCallback((...args) => { if (isViewer) return tolakViewer(); return rawAddRecord(...args); }, [isViewer, tolakViewer, rawAddRecord]);
  const updateRecord = useCallback((...args) => { if (isViewer) return tolakViewer(); return rawUpdateRecord(...args); }, [isViewer, tolakViewer, rawUpdateRecord]);
  // Upload foto kunjungan (Cloudinary) berjalan di level app — lihat src/lib/fotoKunjungan.js
  useAntreanFoto({ db, updateRecord: rawUpdateRecord, aktif: !!user && cloudLoaded && !isViewer });
  const deleteRecord = useCallback((...args) => { if (isViewer) return tolakViewer(); return rawDeleteRecord(...args); }, [isViewer, tolakViewer, rawDeleteRecord]);
  const save         = useCallback((...args) => { if (isViewer) return tolakViewer(); return rawSave(...args); }, [isViewer, tolakViewer, rawSave]);
  const resetDB       = useCallback((...args) => { if (isViewer) return tolakViewer(); return rawResetDB(...args); }, [isViewer, tolakViewer, rawResetDB]);

  // ✅ BARU: Ekspor penuh — semua tahun kontrol + jurnalUmum + seluruh tabel,
  // dibaca LANGSUNG dari server (bukan dari state layar), lalu diunduh/dibagikan
  // sebagai file .json. File ini bisa dipulihkan lewat "Pulihkan dari File Backup".
  // Waktu ekspor terakhir dicatat di perangkat ini untuk pengingat mingguan.
  const lakukanEksporPenuh = useCallback(async () => {
    if (eksporLoading) return;
    setEksporLoading(true);
    try {
      const r = await eksporPenuh();
      if (!r?.ok) { alert("Ekspor penuh GAGAL: " + (r?.message || "tidak diketahui") + "\n\nPastikan online dan sudah login."); return; }
      const nama = `gwg_ekspor_penuh_${new Date().toISOString().slice(0,19).replace(/[:T]/g,"-")}.json`;
      await saveOrShareBlob(new Blob([JSON.stringify(r.snapshot)], { type: "application/json" }), nama);
      try { localStorage.setItem("gwg_last_full_export", String(Date.now())); } catch {}
      setEksporTick(t => t + 1);
    } catch (e) {
      alert("Ekspor penuh gagal disimpan: " + (e?.message || e));
    } finally {
      setEksporLoading(false);
    }
  }, [eksporPenuh, eksporLoading]);
  const hariSejakEksporPenuh = useMemo(() => {
    try {
      const t = Number(localStorage.getItem("gwg_last_full_export"));
      return t ? Math.floor((Date.now() - t) / 86400000) : null; // null = belum pernah di perangkat ini
    } catch { return null; }
  }, [eksporTick]);

  // Jaga-jaga: jika tab yang aktif sekarang tidak boleh diakses oleh role
  // pengguna saat ini (misal role baru saja diturunkan oleh Admin, atau
  // pengguna Sales mencoba membuka URL/state tab terlarang), alihkan ke Dashboard.
  //
  // ✅ FIX: ini SEBAB SEBENARNYA tab "Bagi Hasil" (dan tab manajer-only
  // lain seperti Wilayah/Rute/Produk/Pengguna) selalu balik ke Dashboard
  // tiap refresh — BUKAN soal auth flicker. `isManajer` dihitung dari
  // `currentUserRecord` yang diambil dari `db.pengguna` (data Firebase
  // Realtime Database), dan data itu BELUM tersedia sesaat setelah
  // refresh (baru snapshot pertama Firebase yang menentukan role asli).
  // Selama db.pengguna masih kosong, currentUserRecord = undefined →
  // userRole jatuh ke default "Viewer" → isManajer sementara jadi FALSE,
  // walau user sebenarnya Admin/Manajer. Efek di bawah ini langsung
  // menembak begitu render pertama terjadi (activeTab="bagihasil" dari
  // sessionStorage, tapi isManajer masih false karena db belum sempat
  // sinkron) → langsung dialihkan ke Dashboard SEBELUM role asli sempat
  // termuat. Setelah db.pengguna selesai sinkron & isManajer jadi true,
  // activeTab sudah kadung "dashboard" dan tidak dikembalikan lagi.
  // Perbaikannya: tunda pengecekan ini sampai `cloudLoaded` benar-benar
  // true (snapshot pertama Firebase sudah diterima, role sudah pasti) —
  // supaya tidak menghakimi akses berdasarkan role sementara yang salah.
  // Ditambah jaga-jaga kedua: `loading` (dari useAuth) juga harus sudah
  // selesai — sebelum status login diketahui pasti, `user` masih null
  // sehingga currentUserRecord/isManajer otomatis jatuh ke default
  // "Viewer" yang BUKAN role sungguhan.
  useEffect(() => {
    if (loading || !cloudLoaded) return; // auth & role belum pasti — jangan simpulkan dulu
    if (!canAccessTab(activeTab, { isAdmin, isManajer })) {
      setActiveTab("dashboard");
    }
  }, [activeTab, isAdmin, isManajer, cloudLoaded, loading]);

  // Auto-upgrade toko "Baru" → "Aktif" setelah 30 hari sejak tanggalMasuk
  // Dijalankan sekali saat data cloud sudah selesai dimuat.
  const autoUpgradeDone = useRef(false);
  useEffect(() => {
    if (!cloudLoaded || autoUpgradeDone.current) return;
    autoUpgradeDone.current = true;
    autoUpgradeBaruToAktif(db, updateRecord);
  }, [cloudLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLoginGoogle = async () => {
    setLoginError("");
    try {
      await loginGoogle();
    } catch(e) {
      setLoginError(e.message || "Login gagal");
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight:"100vh", background:T.bg, display:"flex", alignItems:"center", justifyContent:"center", flexDirection:"column", gap:16 }}>
        <img src={brandLogo} alt={brand.companyName} style={{ width:64, height:64, borderRadius:"50%", objectFit:"contain", background:"#fff", padding:6, boxShadow:"0 4px 16px rgba(0,0,0,.1)" }} />
        <div style={{ fontSize:16, color:T.gray600, fontWeight:600 }}>Memuat {brand.companyName}...</div>
      </div>
    );
  }

  // Tampilkan halaman login jika user belum login
  // (baik Firebase sudah dikonfigurasi maupun belum)
  if (!user) {
    return <LoginPage onLoginGoogle={handleLoginGoogle} fbReady={fbReady} error={loginError} />;
  }

  // ✅ WHITE LABEL: wizard untuk mengubah branding/Firebase/Super Admin yang
  // SUDAH berjalan — hanya bisa dibuka Admin yang sudah login (lihat menu
  // ⚙️ di bawah), beda dari SetupWizard di LoginPage yang tampil otomatis
  // sebelum login (instalasi baru, belum ada Firebase sama sekali).
  if (showSetupWizard) {
    // isSuperAdmin dikirim ke wizard supaya tahu boleh/tidaknya dorong
    // perubahan branding ke Firebase (_config) — lihat komentar di
    // SetupWizard.finish(). Admin/Manajer biasa tetap bisa isi wizard,
    // hasilnya cuma berlaku lokal di device itu (tidak tersentralisasi).
    return <SetupWizard onCancel={()=>setShowSetupWizard(false)}
      isSuperAdmin={!!(user && user.email && isSuperAdminEmail(user.email))} />;
  }

  // Semua tab navigasi + tombol Keluar + menu khusus Admin digabung jadi
  // SATU menu hamburger (☰), supaya header lebih ringkas di layar kecil.
  const mainMenuItems = [
    ...TABS.filter(t => canAccessTab(t.key, { isAdmin, isManajer })).map(t => ({
      label: t.label,
      active: activeTab === t.key,
      onClick: () => setActiveTab(t.key),
    })),
    { divider: true },
    { label: "Keluar", icon: Icon.logout, danger: true, onClick: logout },
    ...(isAdmin ? [
      { divider: true },
      { label: "Setup Aplikasi (White Label)", icon: Icon.settings, onClick: ()=>setShowSetupWizard(true) },
      {
        label: "Backup Cepat (unduh sekarang)",
        icon: Icon.zap,
        onClick: async () => {
          const result = await backupNow(db, { reason: "manual-cepat" });
          if (result?.snapshot) {
            downloadJSON(`gwg_backup_${new Date().toISOString().slice(0,19).replace(/[:T]/g,"-")}.json`, result.snapshot);
          }
        },
      },
      { label: "Ekspor Penuh (semua tahun + jurnal)", icon: Icon.download, onClick: () => lakukanEksporPenuh() },
      { label: "Backup & Restore", icon: Icon.save, onClick: openBackupModal },
      {
        label: "Reset Database",
        icon: Icon.warning,
        danger: true,
        onClick: () => { setShowReset(true); setResetStep(1); setResetAlasan(""); setResetConfirmText(""); },
      },
    ] : []),
    // Saklar lisensi: hanya Super Admin. Penegakan sebenarnya di Firebase Rules v32.
    ...(isUserSuperAdmin ? [
      { divider: true },
      { label: "Lisensi (Super Admin)", icon: Icon.crown, onClick: () => setShowLisensi(true) },
    ] : []),
  ];

  return (
    <div style={{ minHeight:"100vh", background:T.bg, fontFamily:T.fontFamily }}>
      {/* HEADER — dibuat "fixed" (freeze) terhadap viewport, selalu diam di
          atas layar persis seperti header halaman chat ini. Pakai
          position:fixed (bukan sticky) supaya tetap diam walau app ini
          di-embed di dalam container dengan scroll sendiri. */}
      <div ref={headerRef} className={ringkas ? "gw-header gw-ringkas" : "gw-header"} style={{ position:"fixed", top:0, left:0, right:0, zIndex:100,
          background:`linear-gradient(135deg, ${T.green} 0%, ${T.greenMid} 100%)`, boxShadow:"0 2px 12px rgba(0,0,0,.15)" }}>
        <div style={{ maxWidth:1400, margin:"0 auto", padding:"0 12px" }}>
          <div className="gw-header-top">
            <div className="gw-header-brand">
              <img src={brandLogo} alt={`${brand.companyName} Logo`} className="gw-header-logo"
                style={{ width:36, height:36, borderRadius:"50%", background:"#fff",
                  padding:2, flexShrink:0, boxShadow:"0 2px 8px rgba(0,0,0,.2)", objectFit:"contain" }} />
              <div style={{ minWidth:0 }}>
                <div className="gw-header-title" style={{ fontWeight:800, color:"#fff", letterSpacing:"-0.02em" }}>{brand.companyName}</div>
                <div className="gw-header-subtitle">
                  <span className="gw-header-tagline">{brand.tagline}</span>
                  <SyncIndicator isOnline={isOnline} fbConnected={fbConnected} writeDeniedCount={writeDenied?.length || 0}
                      syncError={syncError} pendingSync={pendingSync} sendProgressAt={sendProgressAt}
                      syncing={syncing} menunggu={menungguSinkron} rincian={rincianSinkron} dataStillSyncing={dataStillSyncing} lastSendOk={lastSendOk} lastSync={lastSync} sendError={sendError}
                      onKirimSekarang={kirimSekarang} getRingkasAntrean={getRingkasAntrean}
                      onDenied={() => document.getElementById("gw-banner-ditolak")?.scrollIntoView({ behavior: "smooth", block: "center" })} />
                  {user && (
                    <span style={{ background: daruratAktif ? "#DC2626" : "rgba(255,255,255,.2)", borderRadius:4, padding:"0 5px", color:"#fff", fontWeight:700, display:"inline-flex", alignItems:"center", gap:3 }}>
                      {userRole}{daruratAktif && <Icon.warning size={10} strokeWidth={2.5} />}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="gw-header-actions">
              {isManajer && pengajuanSales && pengajuanSales.total > 0 && (
                <button type="button" onClick={bukaPengajuanSales}
                  title={`Pengajuan dari Sales menunggu keputusan: ${pengajuanSales.total}${pengajuanSales.rusak ? ` (${pengajuanSales.rusak} memuat produk rusak)` : ""}. Klik untuk membuka di tab Kontrol.`}
                  aria-label={`${pengajuanSales.total} pengajuan dari Sales menunggu persetujuan`}
                  style={{ display:"flex", alignItems:"center", gap:6, background:"#F59E0B", color:"#fff", border:"none", borderRadius:T.radiusMd, padding:"6px 12px", fontSize:12, fontWeight:700, cursor:"pointer", whiteSpace:"nowrap", fontFamily:"inherit" }}>
                  <span style={{ width:7, height:7, borderRadius:"50%", background:"#fff", animation:"gw-pulse 1.4s ease-in-out infinite" }} />
                  <span>{pengajuanSales.total}</span><span className="gw-hide-xs"> Pengajuan Sales</span>
                </button>
              )}
              <HeaderMenu
                icon={Icon.menu}
                title="Menu"
                items={mainMenuItems}
              />
            </div>
            {/* Baris kedua: di HP melipat saat halaman di-scroll */}
            <div className="gw-header-lipat">
              <div className="gw-header-stats">
                <div className="gw-header-revenue" style={{ display:"flex", alignItems:"center", gap:5, background:"rgba(255,255,255,.12)", borderRadius:T.radiusMd, padding:"6px 14px", fontSize:12, color:"rgba(255,255,255,.9)", fontWeight:600, whiteSpace:"nowrap" }}
                title={dataStillSyncing ? "Data kontrol masih disinkronkan di latar belakang — angka ini bisa masih bertambah" : undefined}>
                <Icon.wallet size={14} strokeWidth={2} /> <span className="gw-hide-xs">Rev: </span>{revSembunyi ? "Rp ••••••" : fmtRp(
                  salesWilayahIds
                    ? analytics.perWilayah.filter(w=>salesWilayahIds.includes(w.id)).reduce((s,w)=>s+w.rev,0)
                    : analytics.totalRev
                )}
                {dataStillSyncing && <span style={{ marginLeft:5, display:"inline-block", width:6, height:6, borderRadius:"50%", background:"#FCD34D", animation:"gw-pulse 1.2s ease-in-out infinite" }} />}
                <button type="button" onClick={toggleRevSembunyi}
                  aria-label={revSembunyi ? "Tampilkan revenue" : "Sembunyikan revenue"} aria-pressed={revSembunyi}
                  title={revSembunyi ? "Tampilkan revenue" : "Sembunyikan revenue"}
                  style={{ display:"inline-flex", alignItems:"center", justifyContent:"center", marginLeft:4, padding:2, background:"transparent",
                    border:"none", color:"inherit", cursor:"pointer", opacity:.85, borderRadius:6 }}>
                  {revSembunyi ? <Icon.eyeOff size={15} strokeWidth={2} /> : <Icon.eye size={15} strokeWidth={2} />}
                </button>
              </div>

              {/* Tombol refresh manual — pengganti "tarik ke bawah untuk
                  refresh" ala browser, yang tidak berfungsi di WebView
                  native (APK). Reload penuh halaman supaya semua listener
                  Firebase tersambung ulang dari awal, berguna terutama
                  setelah sinyal sempat putus-nyambung. */}
              <button
                onClick={() => window.location.reload()}
                title="Muat ulang / sinkronkan data"
                style={{ background:"rgba(255,255,255,.12)", border:"none", borderRadius:T.radiusMd,
                  width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center",
                  color:"#fff", cursor:"pointer", flexShrink:0, transition:T.transition }}
              ><Icon.refresh size={16} strokeWidth={2} /></button>

              {/* Panel "Pengguna Aktif" — daftar sesi/perangkat yang sedang online real-time.
                  Posisi panel dihitung dinamis via useClampedMenuPosition (position:fixed +
                  auto-clamp ke lebar viewport), jadi selalu utuh terlihat di HP dan tidak
                  pernah lagi terpotong di sisi kiri layar seperti sebelumnya. */}
              {user && (
                <div ref={activeUsersRef} className="gw-header-activeusers" style={{ position:"relative" }}>
                  <button onClick={() => setShowActiveUsers(v => !v)}
                    title={`${presenceRingkas.aktif} akun sedang dipakai, ${presenceRingkas.terhubung - presenceRingkas.aktif} terhubung tapi diam`}
                    style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(255,255,255,.12)", border:"none", borderRadius:10, padding:"6px 12px", fontSize:12, color:"#fff", fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }}>
                    <span style={{ width:8, height:8, borderRadius:"50%", background: presenceRingkas.aktif > 0 ? "#22C55E" : "#94A3B8", display:"inline-block", boxShadow:"0 0 0 2px rgba(255,255,255,.4)" }} />
                    {presenceRingkas.aktif}<span className="gw-hide-xs"> Aktif</span>
                  </button>
                  {showActiveUsers && activeUsersMenuStyle && (
                    <div style={{ ...activeUsersMenuStyle, background:"#fff", borderRadius:10, boxShadow:"0 8px 24px rgba(0,0,0,.2)", maxHeight:"60vh", overflowY:"auto", zIndex:250, padding:8 }}>
                      <div style={{ fontSize:11, fontWeight:700, color:T.gray600, padding:"4px 8px", textTransform:"uppercase", letterSpacing:"0.05em" }}>
                        Pengguna Terhubung ({presenceRingkas.terhubung}) · {presenceRingkas.aktif} dipakai
                      </div>
                      {visibleActiveUsers.length === 0 ? (
                        <div style={{ fontSize:12, color:T.gray400, padding:"8px" }}>Tidak ada sesi aktif.</div>
                      ) : visibleActiveUsers.map(au => (
                        <div key={au.email} style={{ display:"flex", alignItems:"center", gap:8, padding:"6px 8px", borderRadius:8, background: au.email===user.email ? T.greenLt : "transparent" }}>
                          <span style={{ width:7, height:7, borderRadius:"50%", background: au.dipakai ? "#22C55E" : "#CBD5E1", flexShrink:0 }} />
                          <div style={{ minWidth:0 }}>
                            <div style={{ fontSize:12, fontWeight:600, color:T.gray800, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>
                              {au.nama || au.email} {au.email===user.email && "(Anda)"}
                              {au.sessionCount > 1 && <span style={{ color:T.gray400, fontWeight:400 }}> · {au.sessionCount} sesi</span>}
                            </div>
                            <div style={{ fontSize:10, color:T.gray400, display:"flex", alignItems:"center", gap:3 }}>{au.role}{isSuperAdminEmail(au.email) && <> · <Icon.crown size={10} strokeWidth={2} /> Super Admin</>}</div>
                            {!au.dipakai && <div style={{ fontSize:10, color:T.gray400 }}>Diam {teksDiam(au.idleMs)} · terhubung di latar belakang</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* User section */}
              {fbReady ? (
                user ? (
                  <div className="gw-header-userinfo" style={{ display:"flex", alignItems:"center", gap:8, minWidth:0 }}>
                    {user.photoURL && (
                      <img src={user.photoURL} alt="" referrerPolicy="no-referrer"
                        onError={e => { e.currentTarget.style.display = "none"; }}
                        style={{ width:28, height:28, borderRadius:"50%", border:"2px solid rgba(255,255,255,.4)", flexShrink:0 }} />
                    )}
                    <div style={{ fontSize:12, color:"rgba(255,255,255,.9)", fontWeight:600, maxWidth:90, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{user.displayName?.split(" ")[0]}</div>
                  </div>
                ) : (
                  <Btn variant="secondary" size="sm" onClick={() => loginGoogle().catch(e => alert("Login gagal: "+e.message))}
                    style={{ background:"rgba(255,255,255,.15)", color:"#fff", border:"1px solid rgba(255,255,255,.3)" }}>
                    <span style={{ fontSize:14 }}>G</span> Login Google
                  </Btn>
                )
              ) : (
                <div style={{ fontSize:11, color:"rgba(255,255,255,.5)", padding:"6px 10px", background:"rgba(255,255,255,.08)", borderRadius:8, display:"flex", alignItems:"center", gap:5 }}>
                  <Icon.save size={12} strokeWidth={2} /> Mode Lokal
                </div>
              )}
              </div>
            </div>
          </div>

          {/* Sync status banner jika Firebase belum dikonfigurasi */}
          {!FIREBASE_CONFIGURED && (
            <div style={{ background:"rgba(196,154,26,.25)", border:"1px solid rgba(196,154,26,.4)", borderRadius:8, padding:"8px 14px",
              marginBottom:12, fontSize:12, color:"#FBF3D9", display:"flex", alignItems:"center", gap:8 }}>
              <Icon.warning size={15} strokeWidth={2} style={{flexShrink:0}} /> <span><b>Mode Lokal:</b> Untuk sinkronisasi lintas perangkat, konfigurasikan Firebase di variabel <code>FIREBASE_CONFIG</code> pada file ini. Lihat instruksi di komentar atas.</span>
            </div>
          )}

          {/* ✅ Banner "masih memuat data awal dari cloud" — supaya di jaringan
              lambat, angka yang masih rendah/nol di Dashboard tidak disalah-
              artikan sebagai "data hilang". Tanpa ini, pengguna hanya melihat
              angka yang diam-diam terus bertambah tanpa penjelasan kenapa
              belum lengkap saat aplikasi baru dibuka. */}
          {user && !isViewer && (
            <KesiapanLapangan cloudLoaded={cloudLoaded} masihMemuat={dataStillSyncing} pendingSync={pendingSync} />
          )}

          {user && firebaseDB && syncing && !cloudLoaded && (
            <div style={{ background:"rgba(59,130,246,.2)", border:"1px solid rgba(59,130,246,.4)", borderRadius:8, padding:"8px 14px",
              marginBottom:12, fontSize:12, color:"#DBEAFE", display:"flex", alignItems:"center", gap:8 }}>
              <Icon.refresh size={15} strokeWidth={2} style={{flexShrink:0}} /> <span><b>Memuat data dari cloud...</b> Angka di bawah masih bisa bertambah sebentar lagi, terutama di jaringan lambat — bukan data yang hilang.</span>
            </div>
          )}

          {/* ✅ BARU: Banner lanjutan setelah pemuatan awal "selesai" tapi
              data kontrol/toko (tabel besar, disinkron per-record) TERNYATA
              masih terus menerima record baru di jaringan lambat. Tanpa ini,
              begitu jeda alami >900ms sempat terjadi di tengah aliran data,
              banner di atas hilang dan pengguna mengira sinkronisasi sudah
              tuntas — padahal baru sebagian data kontrol yang termuat,
              sehingga Total Revenue & rekap sempat tampak jauh lebih kecil
              dari seharusnya (mis. cuma mencerminkan penjualan luar rute
              yang tabelnya kecil & sudah termuat penuh sejak awal). */}
          {user && firebaseDB && !syncing && cloudLoaded && dataStillSyncing && (
            <div style={{ background:"rgba(59,130,246,.2)", border:"1px solid rgba(59,130,246,.4)", borderRadius:8, padding:"8px 14px",
              marginBottom:12, fontSize:12, color:"#DBEAFE", display:"flex", alignItems:"center", gap:8 }}>
              <Icon.refresh size={15} strokeWidth={2} style={{flexShrink:0}} /> <span><b>Masih menerima data kontrol/toko di latar belakang</b> (jaringan lambat) — Total Revenue &amp; rekap penjualan masih akan bertambah, belum final.</span>
            </div>
          )}

        </div>
      </div>

      {/* Spacer — mengganti "ruang" yang tadinya ditempati header sebelum
          header dijadikan position:fixed, supaya konten di bawah tidak
          ketutupan/ketumpuk. Tingginya diukur otomatis dari header asli
          (+ buffer kecil) dan tetap dijaga sinkron kalau tinggi header
          berubah (rotasi layar, resize, dll — lihat efek pengukuran di atas). */}
      <div style={{ height: headerHeight, transition: spacerReady ? "height 0.28s ease" : "none" }} />

      {/* CONTENT */}
      <div className="gw-content" style={{ maxWidth:1400, margin:"0 auto", padding:"24px 20px" }}>
        {/* ✅ BARU: Banner darurat kalau ada perubahan yang DITOLAK security
            rules (bukan sekadar offline). Sengaja dibuat sangat mencolok dan
            tidak bisa ketinggalan — supaya kejadian seperti sebelumnya
            (Admin "menghapus" sesuatu, tapi tampilan lokalnya sudah kadung
            berubah padahal Firebase menolak, sehingga akun lain masih lihat
            data lama) langsung ketahuan saat itu juga, bukan baru sadar
            belakangan setelah bingung kenapa "tidak sinkron". Tombol "Muat
            Ulang" sengaja full page reload (bukan sekadar re-fetch state)
            supaya tampilan pasti kembali 100% sesuai data asli di server. */}
        {isAdmin && cloudLoaded && !eksporBannerTutup && (hariSejakEksporPenuh === null || hariSejakEksporPenuh >= 7) && (
          <div style={{ background:"#FFFBEB", border:"1.5px solid #F59E0B", borderRadius:12, padding:"12px 16px",
            marginBottom:16, display:"flex", alignItems:"center", gap:12, flexWrap:"wrap" }}>
            <div style={{ flex:1, minWidth:200, fontSize:13, color:"#92400E", lineHeight:1.6 }}>
              <b>Ekspor penuh {hariSejakEksporPenuh === null ? "belum pernah dilakukan di perangkat ini" : `terakhir ${hariSejakEksporPenuh} hari lalu`}.</b>{" "}
              Cloud hanya menyimpan 2 backup terakhir; ekspor penuh (semua tahun + jurnal) simpan ke Google Drive/perangkat sebagai cadangan mandiri.
            </div>
            <div style={{ display:"flex", gap:8 }}>
              <Btn size="sm" disabled={eksporLoading} onClick={lakukanEksporPenuh}>{eksporLoading ? "Membaca…" : "Ekspor Sekarang"}</Btn>
              <Btn size="sm" variant="secondary" onClick={()=>setEksporBannerTutup(true)}>Nanti</Btn>
            </div>
          </div>
        )}
        <BannerLisensi lisensi={lisensi} isSuperAdmin={isUserSuperAdmin} />
        {showLisensi && isUserSuperAdmin && <PanelLisensi lisensi={lisensi} onClose={() => setShowLisensi(false)} />}
        {isManajer && !dataStillSyncing && terlewat.totalLalu > 0 && activeTab !== "dashboard" && (
          <div role="alert" style={{ background:T.redLt, border:`1.5px solid ${T.red}`, borderRadius:10, padding:"10px 14px", marginBottom:12, fontSize:12.5, color:T.gray800, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
            <span style={{ flex:1, minWidth:200 }}><b>{terlewat.totalLalu} toko terlewat</b> di rute yang sudah dikerjakan sales dan belum ada kontrolnya.</span>
            <button onClick={() => setActiveTab("dashboard")} style={{ border:"none", background:T.red, color:"#fff", fontWeight:700, fontSize:12, padding:"6px 12px", borderRadius:8, cursor:"pointer", fontFamily:"inherit" }}>Lihat</button>
          </div>
        )}
        {writeDenied && writeDenied.length > 0 && (
          <div id="gw-banner-ditolak" style={{ background:"#FEF2F2", border:"2px solid #DC2626", borderRadius:12,
            padding:"14px 18px", marginBottom:16, display:"flex", alignItems:"flex-start", gap:12,
            flexWrap:"wrap" }}>
            <span style={{ color:"#DC2626", flexShrink:0 }}><Icon.ban size={22} strokeWidth={2} /></span>
            <div style={{ flex:1, minWidth:200 }}>
              <div style={{ fontWeight:800, fontSize:14, color:"#DC2626", marginBottom:4 }}>
                {writeDenied.length} perubahan DITOLAK server — tidak ada izin
              </div>
              <div style={{ fontSize:12.5, color:"#7F1D1D", lineHeight:1.6 }}>
                Server menolak perubahan ini (bukan soal koneksi), jadi datanya <b>belum tersimpan di server</b>,
                walau layar Anda mungkin masih menampilkannya. Perubahan ini <b>tetap aman tersimpan di perangkat ini</b> dan
                tidak akan hilang sendiri. Pilih: <b>Kirim Ulang</b> (mis. setelah Admin memberi izin),
                <b> Simpan Cadangan</b> (file JSON), atau <b>Buang</b> kalau memang tidak diperlukan.
              </div>
            </div>
            <div style={{ display:"flex", gap:8, flexShrink:0, flexWrap:"wrap" }}>
              <Btn size="sm" variant="danger" icon={Icon.refresh} onClick={async ()=>{ await retryDenied(); }}>Kirim Ulang</Btn>
              <Btn size="sm" variant="secondary" onClick={async ()=>{
                const rows = await exportDenied();
                await downloadJSON(`perubahan-ditolak-${new Date().toISOString().slice(0,10)}.json`, rows);
              }}>Simpan Cadangan</Btn>
              <Btn size="sm" variant="secondary" onClick={async ()=>{
                if (window.confirm(`Buang ${writeDenied.length} perubahan yang ditolak? Ini tidak bisa dibatalkan. Halaman akan dimuat ulang supaya tampilan kembali sesuai data di server.`)) {
                  await discardDenied();
                  window.location.reload();
                }
              }}>Buang</Btn>
              <Btn size="sm" variant="secondary" onClick={clearWriteDenied}>Tutup</Btn>
            </div>
          </div>
        )}
        {/* ✅ FIX: sebelumnya setiap tab di-render kondisional penuh
            ({activeTab==="x" && <TabX/>}), jadi pindah tab = komponen lama
            di-UNMOUNT total (state lokalnya, termasuk semua filter, ikut
            hilang) dan komponen baru dipasang dari nol. Begitu balik lagi
            ke tab sebelumnya, filter kembali ke default. Sekarang semua tab
            yang boleh diakses tetap "hidup" (mounted) di background, cuma
            disembunyikan lewat CSS (display:none) saat tidak aktif — jadi
            filter, hasil pencarian, dan state lain tetap tersimpan persis
            seperti saat ditinggalkan. Pengecekan izin akses (canAccessTab)
            tetap dilakukan SEBELUM komponennya sempat dipasang sama sekali,
            jadi tab yang memang tidak boleh diakses tetap tidak pernah ikut
            di-render (bukan cuma disembunyikan). Ini melengkapi (bukan
            menggantikan) fix sessionStorage activeTab di atas — yang itu
            mengingat tab mana yang aktif lintas refresh, yang ini menjaga
            state DI DALAM tiap tab tetap utuh saat pindah-pindah tab. */}
        <PanelTab aktif={activeTab==="dashboard"} fallback={<TabLoadingFallback />}>
          <Dashboard db={db} analytics={analytics} salesWilayahIds={salesWilayahIds} dataStillSyncing={dataStillSyncing} bolehAturPeringatan={isManajer} lihatTerlewat={isManajer} tahunBelumDimuat={tahunBelumDimuatDashboard} onMuatTahun={loadKontrolYear} />
        </PanelTab>
        {/* Tiap tab punya PanelTab sendiri: dipasang saat pertama dibuka, dibekukan saat tersembunyi.
            Tab yang gagal lolos canAccessTab() tidak pernah dirender. */}
          {canAccessTab("wilayah",  { isAdmin, isManajer }) && (
            <PanelTab aktif={activeTab==="wilayah"} fallback={<TabLoadingFallback />}>
              <TabWilayah   db={db} addRecord={addRecord} updateRecord={updateRecord} deleteRecord={deleteRecord} />
            </PanelTab>
          )}
          {canAccessTab("rute",     { isAdmin, isManajer }) && (
            <PanelTab aktif={activeTab==="rute"} fallback={<TabLoadingFallback />}>
              <TabRute      db={db} addRecord={addRecord} updateRecord={updateRecord} deleteRecord={deleteRecord} />
            </PanelTab>
          )}
          {canAccessTab("toko",     { isAdmin, isManajer }) && (
            <PanelTab aktif={activeTab==="toko"} fallback={<TabLoadingFallback />}>
              <TabToko      db={db} addRecord={addRecord} updateRecord={updateRecord} deleteRecord={deleteRecord} save={save} salesWilayahIds={salesWilayahIds || TANPA_WILAYAH} isSalesRestricted={!isManajer} bolehFotoToko={!!currentUserRecord?.bolehFotoToko} bolehUbahNamaToko={!!currentUserRecord?.bolehUbahNamaToko} bolehPindahRuteToko={!!currentUserRecord?.bolehPindahRuteToko} bolehTambahToko={!!currentUserRecord?.bolehTambahToko} createdBy={user?.email || null} tanpaPersetujuan={!!currentUserRecord?.langsungDisetujui} />
            </PanelTab>
          )}
          {canAccessTab("produk",   { isAdmin, isManajer }) && (
            <PanelTab aktif={activeTab==="produk"} fallback={<TabLoadingFallback />}>
              <TabProduk    db={db} addRecord={addRecord} updateRecord={updateRecord} deleteRecord={deleteRecord} />
            </PanelTab>
          )}
          {canAccessTab("kontrol",  { isAdmin, isManajer }) && (
            <PanelTab aktif={activeTab==="kontrol"} fallback={<TabLoadingFallback />}>
              <TabKontrol   db={db} addRecord={addRecord} updateRecord={updateRecord} deleteRecord={deleteRecord} save={save} salesWilayahIds={salesWilayahIds}
                isManajer={isManajer} loadedKontrolYears={loadedKontrolYears} availableKontrolYears={availableKontrolYears} dataStillSyncing={dataStillSyncing}
                harusLokasi={wajibLokasi(db, currentUserRecord)} harusFoto={wajibFoto(db, currentUserRecord)} postJurnal={postJurnal} voidJurnal={voidJurnal} createdBy={user?.email || null} bolehFotoToko={!!currentUserRecord?.bolehFotoToko} bolehTambahToko={!!currentUserRecord?.bolehTambahToko} bolehTentukanRusak={!!currentUserRecord?.bolehTentukanRusak} tanpaPersetujuan={!!currentUserRecord?.langsungDisetujui} />
            </PanelTab>
          )}
          {canAccessTab("rekap",    { isAdmin, isManajer }) && (
            <PanelTab aktif={activeTab==="rekap"} fallback={<TabLoadingFallback />}>
              <TabRekap     db={db} analytics={analytics} salesWilayahIds={salesWilayahIds}
                addRecord={addRecord} updateRecord={updateRecord} deleteRecord={deleteRecord} save={save} isManajer={isManajer} dataStillSyncing={dataStillSyncing}
                archivedKontrolYears={archivedKontrolYears} tahunBelumDimuat={tahunBelumDimuatSemua} onMuatTahun={loadKontrolYear} 
                postJurnal={postJurnal} voidJurnal={voidJurnal} createdBy={user?.email || null} harusLokasi={wajibLokasi(db, currentUserRecord)} harusFoto={wajibFoto(db, currentUserRecord)} bolehFotoToko={!!currentUserRecord?.bolehFotoToko} bolehTambahToko={!!currentUserRecord?.bolehTambahToko} bolehTentukanRusak={!!currentUserRecord?.bolehTentukanRusak} tanpaPersetujuan={!!currentUserRecord?.langsungDisetujui} loadedKontrolYears={loadedKontrolYears} availableKontrolYears={availableKontrolYears} />
            </PanelTab>
          )}
          {canAccessTab("bagihasil",{ isAdmin, isManajer }) && (
            <PanelTab aktif={activeTab==="bagihasil"} fallback={<TabLoadingFallback />}>
              <TabBagiHasil cekJurnalTerarsip={cekJurnalTerarsip} bisaBukaKunci={isAdmin} db={db} analytics={analytics} save={save} addRecord={addRecord} updateRecord={updateRecord} deleteRecord={deleteRecord}
                archivedKontrolYears={archivedKontrolYears} tahunBelumDimuat={tahunBelumDimuatSemua} onMuatTahun={loadKontrolYear} archivedKontrolAgregat={archivedKontrolAgregat}
                recalcArchivedYearAgregat={recalcArchivedYearAgregat} totalArsipPcsTerjual={totalArsipPcsTerjual}
                postJurnal={postJurnal} voidJurnal={voidJurnal} createdBy={user?.email || null} />
            </PanelTab>
          )}
          {canAccessTab("pengguna", { isAdmin, isManajer }) && (
            <PanelTab aktif={activeTab==="pengguna"} fallback={<TabLoadingFallback />}>
              <TabPengguna  db={db} addRecord={addRecord} updateRecord={updateRecord} deleteRecord={deleteRecord} isEmergencyAdmin={isEmergencyAdmin} listDeletedUsers={listDeletedUsers} restoreDeletedUser={restoreDeletedUser} activeUsers={visibleActiveUsers} pindahIdPengguna={pindahIdPengguna}  viewerIsSuperAdmin={isUserSuperAdmin} />
            </PanelTab>
          )}
      </div>

      <BottomNav aktif={activeTab} onPilih={setActiveTab} isAdmin={isAdmin} isManajer={isManajer} />

      {/* BACKUP & RESTORE — hanya Admin (tombol disembunyikan untuk role lain) */}
      {showBackup && isAdmin && (
        <Modal title={<><Icon.save size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Backup & Restore Data</>} onClose={()=>{ setShowBackup(false); setRestoreTarget(null); setRestoreConfirmText(""); setRestoreFileError(""); setBackupCloudMsg(null); }}>
          <div style={{ padding:"4px 0 8px" }}>
            <div style={{ fontSize:13, color:T.gray400, marginBottom:16 }}>
              Sistem otomatis membuat backup 1x/hari ke cloud. Anda juga bisa membuat backup manual kapan saja, atau mengunduh salinan ke perangkat.
            </div>

            <div style={{ display:"flex", gap:10, marginBottom:20, flexWrap:"wrap" }}>
              <Btn icon={eksporLoading ? Icon.refresh : Icon.download} disabled={eksporLoading} onClick={lakukanEksporPenuh}>
                {eksporLoading ? "Membaca dari server..." : "Unduh Backup Sekarang (.json)"}
              </Btn>
              <Btn variant="secondary" disabled={backupLoading} icon={backupLoading ? Icon.refresh : Icon.cloud} onClick={async () => {
                setBackupLoading(true);
                setBackupCloudMsg(null);
                const result = await backupNow(db, { reason: "manual" });
                setBackupCloudMsg(result.cloudOk
                  ? { ok: true, message: "Snapshot berhasil disimpan ke Firebase." }
                  : { ok: false, message: `Gagal menyimpan ke cloud: ${result.cloudError || "tidak diketahui"}. Salinan lokal tetap tersimpan di perangkat ini.` });
                try { setBackupList(await listBackups()); } catch { /* daftar gagal dimuat; snapshot tetap tersimpan */ }
                setBackupLoading(false);
              }}>
                {backupLoading ? "Menyimpan..." : "Simpan Snapshot ke Cloud (Firebase)"}
              </Btn>
              {/* ── GOOGLE DRIVE UPLOAD ── */}
              <Btn
                variant="secondary"
                disabled={gDriveLoading}
                onClick={() => { setGDriveMsg(null); uploadToGDrive(); }}
                style={{ background:"#fff", color:"#444", border:"1px solid #ddd",
                  display:"flex", alignItems:"center", gap:6, fontWeight:600,
                  opacity: gDriveLoading ? 0.7 : 1 }}
                title={user ? "Upload backup JSON ke Google Drive Anda" : "Login Google diperlukan untuk upload ke Drive"}
              >
                {/* Google Drive logo (triangle triskelion) */}
                <svg width="18" height="16" viewBox="0 0 87.3 78" xmlns="http://www.w3.org/2000/svg">
                  <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H.1c0 1.55.4 3.1 1.2 4.5z" fill="#0066DA"/>
                  <path d="M43.65 25L29.9 1.2C28.55 2 27.4 3.1 26.6 4.5L1.3 48.05c-.8 1.4-1.2 2.95-1.2 4.5h27.5z" fill="#00AC47"/>
                  <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8z" fill="#EA4335"/>
                  <path d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z" fill="#00832D"/>
                  <path d="M59.8 52.55H27.5L13.75 76.35c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.4 4.5-1.2z" fill="#2684FC"/>
                  <path d="M73.4 26.05l-12.65-21.9c-.15-.3-.35-.55-.55-.85L44.45 25 59.8 52.55H87.3c0-1.6-.4-3.1-1.2-4.5z" fill="#FFBA00"/>
                </svg>
                {gDriveLoading ? "Mengunggah…" : "Upload ke Google Drive"}
              </Btn>
            </div>

            {backupCloudMsg && (
              <div style={{ display:"flex", alignItems:"center", gap:6, padding:"8px 12px", borderRadius:8, marginBottom:16, fontSize:12,
                background: backupCloudMsg.ok ? T.greenLt : "#FEF2F2",
                color: backupCloudMsg.ok ? T.green : "#DC2626",
                border: `1px solid ${backupCloudMsg.ok ? T.green+"55" : "#FCA5A5"}` }}>
                {backupCloudMsg.ok ? <Icon.checkCircle size={14} strokeWidth={2} /> : <Icon.warning size={14} strokeWidth={2} />}
                {backupCloudMsg.message}
              </div>
            )}

            <div style={{ fontSize:13, fontWeight:600, color:T.gray800, marginBottom:8, marginTop:8 }}>Pulihkan dari File Backup</div>
            <div style={{ fontSize:12, color:T.gray400, marginBottom:10, lineHeight:1.6 }}>
              Punya file backup <code>.json</code> yang tersimpan di perangkat (dari "Unduh Backup Sekarang") atau
              yang sebelumnya diunggah ke Google Drive lalu diunduh ulang? Unggah file tersebut di sini untuk
              memulihkan data — tidak perlu menunggu masuk daftar Riwayat Backup Cloud di bawah.
            </div>
            <div style={{ display:"flex", gap:10, marginBottom:8, flexWrap:"wrap" }}>
              <Btn variant="secondary" icon={Icon.folder} onClick={() => restoreFileRef.current?.click()}>
                Pilih File Backup (.json) untuk Dipulihkan
              </Btn>
            </div>
            <input ref={restoreFileRef} type="file" accept=".json,application/json" style={{ display:"none" }} onChange={handleRestoreFileChange} />
            {restoreFileError && (
              <div style={{ display:"flex", alignItems:"center", gap:6, background:T.redLt, border:`1px solid #FCA5A5`, borderRadius:8, padding:"8px 12px",
                marginBottom:16, fontSize:12, color:T.red }}>
                <Icon.warning size={14} strokeWidth={2} />
                {restoreFileError}
              </div>
            )}

            {/* Status pesan Google Drive upload */}
            {gDriveMsg && (
              <div style={{
                padding:"10px 14px", borderRadius:8, marginBottom:16, fontSize:13,
                background: gDriveMsg.ok ? T.greenLt : "#FEF2F2",
                color: gDriveMsg.ok ? T.green : "#DC2626",
                border: `1px solid ${gDriveMsg.ok ? T.green+"55" : "#FCA5A5"}`,
                display:"flex", alignItems:"flex-start", gap:10, flexWrap:"wrap"
              }}>
                <span style={{ flex:1, display:"flex", alignItems:"center", gap:6 }}>
                  {gDriveMsg.ok ? <Icon.checkCircle size={15} strokeWidth={2} /> : <Icon.warning size={15} strokeWidth={2} />}
                  {gDriveMsg.text}
                </span>
                {gDriveMsg.ok && gDriveMsg.link && (
                  <a href={gDriveMsg.link} target="_blank" rel="noopener noreferrer"
                    style={{ color:"#1D4ED8", fontWeight:600, whiteSpace:"nowrap", display:"inline-flex", alignItems:"center", gap:4 }}>
                    <Icon.link size={13} strokeWidth={2} /> Buka di Drive
                  </a>
                )}
                {!gDriveMsg.ok && (
                  <div style={{ fontSize:11, opacity:.8, width:"100%", marginTop:4 }}>
                    Pastikan <b>Google Drive API</b> aktif di Google Cloud Console dan scope <code>drive.file</code> sudah ditambahkan ke OAuth consent screen project Firebase Anda.
                  </div>
                )}
              </div>
            )}

            <div style={{ fontSize:13, fontWeight:600, color:T.gray800, marginBottom:8, display:"flex", alignItems:"center", gap:6 }}><Icon.calendar size={15} strokeWidth={2}/> Data Penjualan (Kontrol) per Tahun</div>
            <div style={{ fontSize:12, color:T.gray400, marginBottom:10, lineHeight:1.6 }}>
              Untuk hemat kuota Firebase gratis, hanya tahun berjalan (<b>{new Date().getFullYear()}</b>) yang otomatis dimuat. Pada Januari–Maret,
              Admin/Manajer juga otomatis memuat <b>{new Date().getFullYear()-1}</b> (untuk tutup buku &amp; rekap akhir tahun).
              Tahun lain dimuat manual di sini bila perlu dilihat di laporan/rekap — data kontrol <b>dan</b> jurnal tahun itu ikut dimuat.
            </div>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:16 }}>
              {availableKontrolYears.length === 0 && (
                <div style={{ fontSize:12, color:T.gray400 }}>Belum ada indeks tahun (normal jika data kontrol masih struktur lama / belum ada data sama sekali).</div>
              )}
              {availableKontrolYears.map(y => {
                const isLoaded = loadedKontrolYears.includes(y);
                return (
                  <Btn key={y} variant={isLoaded ? "secondary" : "primary"} disabled={isLoaded}
                    icon={isLoaded ? Icon.checkCircle : Icon.arrowDown}
                    onClick={() => loadKontrolYear(y)}>
                    {isLoaded ? `${y} (dimuat)` : `Muat tahun ${y}`}
                  </Btn>
                );
              })}
            </div>

            <div style={{ fontSize:13, fontWeight:600, color:T.gray800, marginBottom:8, display:"flex", alignItems:"center", gap:6 }}><Icon.archive size={15} strokeWidth={2}/> Arsipkan Tahun Lama ke Google Drive</div>
            <div style={{ fontSize:12, color:T.gray400, marginBottom:10, lineHeight:1.6 }}>
              Pindahkan data kontrol satu tahun dari Realtime Database (kuota 1GB) ke Google Drive Anda (15GB
              gratis, tanpa perlu upgrade paket Firebase) sebagai satu file arsip. Data <b>tidak hilang</b> — tetap
              bisa dilihat &amp; diexport kapan saja lewat daftar arsip di bawah. Sebaiknya jangan arsipkan tahun
              berjalan/tahun kemarin yang masih sering dibuka. Aksi ini akan meminta izin akses Google Drive
              (popup login) jika belum pernah diberikan sebelumnya.
            </div>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:12 }}>
              {availableKontrolYears.filter(y => !archivedKontrolYears.includes(y)).length === 0 && (
                <div style={{ fontSize:12, color:T.gray400 }}>Tidak ada tahun yang bisa diarsipkan saat ini.</div>
              )}
              {availableKontrolYears.filter(y => !archivedKontrolYears.includes(y)).map(y => (
                <Btn key={`arch-${y}`} variant="secondary" size="sm" disabled={archivingYear !== null || !!alasanArsip("kontrol", y)} title={alasanArsip("kontrol", y) || ""}
                  icon={archivingYear === y ? Icon.refresh : Icon.archive}
                  onClick={async () => {
                    if (!confirm(`Arsipkan data kontrol tahun ${y}?\n\nData akan dipindah ke Google Drive Anda dan dihapus dari database aktif (tetap bisa dilihat/diexport lagi kapan saja dari daftar arsip). Anda mungkin diminta login/izin akses Google Drive.`)) return;
                    setArchivingYear(y);
                    setArchiveMsg(null);
                    const result = await archiveKontrolYear(y);
                    setArchiveMsg(result);
                    setArchivingYear(null);
                  }}>
                  {archivingYear === y ? `Mengarsipkan ${y}...` : `Arsipkan ${y}`}
                </Btn>
              ))}
            </div>
            {availableKontrolYears.filter(y => !archivedKontrolYears.includes(y) && alasanArsip("kontrol", y)).map(y => (
              <div key={`why-${y}`} style={{ fontSize:11, color:T.gray400, marginBottom:6 }}>{y}: {alasanArsip("kontrol", y)}</div>
            ))}
            {archiveMsg && (
              <div style={{ display:"flex", alignItems:"center", gap:6, padding:"10px 14px", borderRadius:8, marginBottom:16, fontSize:12,
                background: archiveMsg.ok ? T.greenLt : "#FEE2E2", color: archiveMsg.ok ? T.green : "#991B1B" }}>
                {archiveMsg.ok ? <Icon.checkCircle size={14} strokeWidth={2} /> : <Icon.warning size={14} strokeWidth={2} />}
                {archiveMsg.message}
              </div>
            )}

            {archivedKontrolYears.length > 0 && (
              <>
                <div style={{ fontSize:13, fontWeight:600, color:T.gray800, marginBottom:8, display:"flex", alignItems:"center", gap:6 }}><Icon.package size={15} strokeWidth={2}/> Data Kontrol yang Sudah Diarsipkan</div>
                <div style={{ display:"flex", flexDirection:"column", gap:6, marginBottom:16 }}>
                  {archivedKontrolYears.map(y => (
                    <div key={`archrow-${y}`} style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap",
                      padding:"8px 10px", borderRadius:8, background:T.gray50, border:`1px solid ${T.gray200}` }}>
                      <span style={{ fontSize:13, fontWeight:600, flex:1, display:"flex", alignItems:"center", gap:5 }}><Icon.calendar size={13} strokeWidth={2}/> Tahun {y}</span>
                      {arsipDihapus.includes(y) ? <span style={{ fontSize:12, color:T.gray400 }}>File sudah dihapus</span> : <>
                      {isManajer && <Btn variant="secondary" size="sm" disabled={archivingYear !== null} icon={Icon.refresh}
                        onClick={async () => {
                          if (!confirm(`Pulihkan data kontrol tahun ${y} ke database aktif?`)) return;
                          setArchivingYear(y);
                          setArchiveMsg(await pulihkanArsip("kontrol", y));
                          setArchivingYear(null);
                        }}>Pulihkan</Btn>}
                      <Btn variant="secondary" size="sm" icon={Icon.eye}
                        onClick={async () => {
                          setViewArchiveYear(y);
                          setViewArchiveData("loading");
                          const result = await viewArchivedKontrolYear(y);
                          setViewArchiveData(result.ok ? result : { ok:false, message: result.message, records: [] });
                        }}>Lihat</Btn>
                      <Btn variant="secondary" size="sm" disabled={exportingArchiveYear === y}
                        icon={exportingArchiveYear === y ? Icon.refresh : Icon.download}
                        onClick={async () => {
                          setExportingArchiveYear(y);
                          const result = await viewArchivedKontrolYear(y);
                          if (result.ok) {
                            exportExcel(result.records, autoColumns(result.records), `Arsip Kontrol ${y}`, `arsip_kontrol_${y}`, { tetapNol: true });
                          } else {
                            alert(result.message || "Gagal mengekspor arsip.");
                          }
                          setExportingArchiveYear(null);
                        }}>{exportingArchiveYear === y ? "Menyiapkan..." : "Export Excel"}</Btn>
                      <Btn variant="danger" size="sm" icon={Icon.delete} onClick={() => { setDeleteArchiveConfirmYear(y); setDeleteArchiveConfirmText(""); }}>Hapus</Btn>
                      </>}
                    </div>
                  ))}
                </div>
              </>
            )}

            <div style={{ fontSize:13, fontWeight:600, color:T.gray800, marginBottom:8, marginTop:8, display:"flex", alignItems:"center", gap:6 }}><Icon.archive size={15} strokeWidth={2}/> Arsipkan Jurnal Umum (Akuntansi) ke Google Drive</div>
            <div style={{ fontSize:12, color:T.gray400, marginBottom:10, lineHeight:1.6 }}>
              Sama seperti arsip data Kontrol — memindahkan seluruh entry <b>jurnalUmum</b> satu tahun (termasuk yang
              sudah dibatalkan/void, untuk audit trail lengkap) ke Google Drive lalu menghapusnya dari database aktif.
              Sebaiknya HANYA arsipkan tahun yang seluruh bulannya sudah Tutup Buku, dan pastikan tidak akan
              "Buka Kunci" bulan manapun di tahun itu lagi — setelah diarsipkan, data harus dipulihkan dulu lewat tombol Pulihkan
              kalau suatu saat perlu dibuka kembali.
            </div>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:12 }}>
              {(() => {
                const currentYear = String(new Date().getFullYear());
                const jurnalYears = [...new Set((db.jurnalUmum||[]).map(j => kontrolYearOf(j)))]
                  .filter(y => y !== currentYear && !archivedJurnalYears.includes(y)).sort();
                if (jurnalYears.length === 0) return <div style={{ fontSize:12, color:T.gray400 }}>Tidak ada tahun jurnal (selain tahun berjalan) yang bisa diarsipkan saat ini.</div>;
                return jurnalYears.map(y => (
                  <Btn key={`arch-jurnal-${y}`} variant="secondary" size="sm" disabled={archivingJurnalYear !== null || !!alasanArsip("jurnalUmum", y)} title={alasanArsip("jurnalUmum", y) || ""}
                    icon={archivingJurnalYear === y ? Icon.refresh : Icon.archive}
                    onClick={async () => {
                      if (!confirm(`Arsipkan seluruh jurnal umum tahun ${y}?\n\nData akan dipindah ke Google Drive Anda dan dihapus dari database aktif. Pastikan tahun ini tidak akan dibuka/dikoreksi lagi (Buka Kunci) sebelum melanjutkan.`)) return;
                      setArchivingJurnalYear(y);
                      setArchiveJurnalMsg(null);
                      const result = await archiveJurnalTahun(y);
                      setArchiveJurnalMsg(result);
                      setArchivingJurnalYear(null);
                    }}>
                    {archivingJurnalYear === y ? `Mengarsipkan ${y}...` : `Arsipkan Jurnal ${y}`}
                  </Btn>
                ));
              })()}
            </div>
            {archiveJurnalMsg && (
              <div style={{ display:"flex", alignItems:"center", gap:6, padding:"10px 14px", borderRadius:8, marginBottom:16, fontSize:12,
                background: archiveJurnalMsg.ok ? T.greenLt : "#FEE2E2", color: archiveJurnalMsg.ok ? T.green : "#991B1B" }}>
                {archiveJurnalMsg.ok ? <Icon.checkCircle size={14} strokeWidth={2} /> : <Icon.warning size={14} strokeWidth={2} />}
                {archiveJurnalMsg.message}
              </div>
            )}
            {archivedJurnalYears.length > 0 && (
              <div style={{ display:"flex", flexDirection:"column", gap:6, marginBottom:16 }}>
                {archivedJurnalYears.map(y => (
                  <div key={`jr-${y}`} style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                    <span style={{ fontSize:13, fontWeight:600, flex:1 }}>Jurnal {y}</span>
                    <Btn variant="secondary" size="sm" icon={Icon.download}
                      onClick={async () => setArchiveJurnalMsg(await exportArsipJurnal(y))}>Unduh</Btn>
                    {isAdmin && <Btn variant="secondary" size="sm" disabled={archivingJurnalYear !== null} icon={Icon.refresh}
                      onClick={async () => {
                        if (!confirm(`Pulihkan jurnal tahun ${y}? Kunci Tutup Buku tahun itu dibuka sementara lalu dipasang lagi. Jangan tutup aplikasi selama proses.`)) return;
                        setArchivingJurnalYear(y);
                        setArchiveJurnalMsg(await pulihkanArsip("jurnalUmum", y));
                        setArchivingJurnalYear(null);
                      }}>Pulihkan</Btn>}
                  </div>
                ))}
              </div>
            )}

            {viewArchiveYear && (
              <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.5)", zIndex:1000,
                display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}
                onClick={() => { setViewArchiveYear(null); setViewArchiveData(null); }}>
                <div style={{ background:"#fff", borderRadius:12, padding:20, maxWidth:640, maxHeight:"80vh",
                  overflow:"auto", width:"100%" }} onClick={e => e.stopPropagation()}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
                    <div style={{ fontSize:15, fontWeight:700, display:"flex", alignItems:"center", gap:6 }}><Icon.package size={17} strokeWidth={2}/> Arsip Kontrol {viewArchiveYear}</div>
                    <button onClick={() => { setViewArchiveYear(null); setViewArchiveData(null); }}
                      style={{ border:"none", background:"none", display:"flex", cursor:"pointer", color:T.gray600 }}><Icon.close size={18} strokeWidth={2} /></button>
                  </div>
                  {viewArchiveData === "loading" && <div style={{ fontSize:13, color:T.gray400, display:"flex", alignItems:"center", gap:6 }}><Icon.refresh size={14} strokeWidth={2}/> Memuat arsip dari Storage...</div>}
                  {viewArchiveData && viewArchiveData !== "loading" && !viewArchiveData.ok && (
                    <div style={{ fontSize:13, color:"#991B1B", display:"flex", alignItems:"center", gap:6 }}><Icon.warning size={14} strokeWidth={2}/> {viewArchiveData.message}</div>
                  )}
                  {viewArchiveData && viewArchiveData !== "loading" && viewArchiveData.ok && (
                    <>
                      <div style={{ fontSize:12, color:T.gray400, marginBottom:10 }}>
                        {viewArchiveData.recordCount} data · diarsipkan {viewArchiveData.archivedAt ? new Date(viewArchiveData.archivedAt).toLocaleString("id-ID") : "-"}
                      </div>
                      <div style={{ overflowX:"auto" }}>
                        <table style={{ width:"100%", fontSize:11, borderCollapse:"collapse" }}>
                          <thead><tr>
                            {autoColumns(viewArchiveData.records).slice(0,8).map(c => (
                              <th key={c.key} style={{ textAlign:"left", padding:"4px 6px", borderBottom:`2px solid ${T.gray200}`, whiteSpace:"nowrap" }}>{c.label}</th>
                            ))}
                          </tr></thead>
                          <tbody>
                            {viewArchiveData.records.slice(0,100).map((r,i) => (
                              <tr key={i} style={{ borderBottom:`1px solid ${T.gray100}` }}>
                                {autoColumns(viewArchiveData.records).slice(0,8).map(c => (
                                  <td key={c.key} style={{ padding:"4px 6px", whiteSpace:"nowrap" }}>{String(r[c.key] ?? "")}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {viewArchiveData.records.length > 100 && (
                        <div style={{ fontSize:11, color:T.gray400, marginTop:8 }}>Menampilkan 100 dari {viewArchiveData.records.length} data. Gunakan "Export Excel" untuk melihat semuanya.</div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {deleteArchiveConfirmYear && (
              <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.5)", zIndex:1000,
                display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
                <div style={{ background:"#fff", borderRadius:12, padding:20, maxWidth:420, width:"100%" }}>
                  <div style={{ fontSize:15, fontWeight:700, marginBottom:8, color:"#991B1B", display:"flex", alignItems:"center", gap:6 }}><Icon.delete size={16} strokeWidth={2}/> Hapus Arsip Permanen</div>
                  <div style={{ fontSize:13, color:T.gray600, marginBottom:12, lineHeight:1.6 }}>
                    Ini akan menghapus arsip tahun <b>{deleteArchiveConfirmYear}</b> secara permanen dari Google Drive.
                    Data <b>TIDAK BISA</b> dikembalikan setelah ini. Pastikan sudah export/simpan sendiri kalau masih perlu.
                  </div>
                  <input type="text" value={deleteArchiveConfirmText} onChange={e => setDeleteArchiveConfirmText(e.target.value)}
                    placeholder="Ketik HAPUS untuk konfirmasi"
                    style={{ width:"100%", padding:"8px 10px", fontSize:13, border:`1px solid ${T.gray200}`, borderRadius:8, marginBottom:12, fontFamily:"inherit" }} />
                  <div style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
                    <Btn variant="secondary" size="sm" onClick={() => setDeleteArchiveConfirmYear(null)}>Batal</Btn>
                    <Btn variant="danger" size="sm" disabled={deleteArchiveConfirmText.trim().toUpperCase() !== "HAPUS"}
                      onClick={async () => {
                        const y = deleteArchiveConfirmYear;
                        setDeleteArchiveConfirmYear(null);
                        const result = await deleteArchivedKontrolYear(y);
                        setArchiveMsg(result.ok ? { ok:true, message:`Arsip tahun ${y} berhasil dihapus permanen.` } : result);
                      }}>Hapus Permanen</Btn>
                  </div>
                </div>
              </div>
            )}

            <div style={{ fontSize:13, fontWeight:600, color:T.gray800, marginBottom:8, display:"flex", alignItems:"center", gap:6 }}><Icon.wrench size={15} strokeWidth={2}/> Migrasi Struktur Data Lama</div>
            <div style={{ fontSize:12, color:T.gray400, marginBottom:10, lineHeight:1.6 }}>
              Sekali jalan: memindahkan data kontrol lama (satu tabel besar) ke struktur per-tahun. Data diverifikasi
              tersalin dengan benar dulu sebelum salinan lama dihapus — aman diulang jika gagal di tengah jalan.
              Disarankan tekan "Unduh Backup Sekarang" dulu sebelum menjalankan ini.
            </div>
            <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap", marginBottom:8 }}>
              <input type="text" value={migrateConfirmText} onChange={e=>setMigrateConfirmText(e.target.value)}
                placeholder="Ketik MIGRASI untuk aktifkan tombol"
                style={{ padding:"8px 10px", fontSize:13, border:`1px solid ${T.gray200}`, borderRadius:8, fontFamily:"inherit" }} />
              <Btn variant="danger" disabled={migrating || migrateConfirmText.trim().toUpperCase() !== "MIGRASI"}
                icon={migrating ? Icon.refresh : Icon.wrench}
                onClick={async () => {
                  setMigrating(true);
                  setMigrationResult(null);
                  const result = await runKontrolYearMigration();
                  setMigrationResult(result);
                  setMigrating(false);
                  setMigrateConfirmText("");
                }}>
                {migrating ? "Memigrasi..." : "Jalankan Migrasi Sekarang"}
              </Btn>
            </div>
            {migrationResult && (
              <div style={{ padding:"10px 14px", borderRadius:8, marginBottom:16, fontSize:12,
                background: migrationResult.ok ? T.greenLt : "#FEF2F2",
                color: migrationResult.ok ? T.green : "#DC2626",
                border: `1px solid ${migrationResult.ok ? T.green+"55" : "#FCA5A5"}` }}>
                {migrationResult.message}
              </div>
            )}

            <div style={{ fontSize:13, fontWeight:600, color:T.gray800, marginBottom:8 }}>Riwayat Backup Cloud</div>
            {!user && (
              <div style={{ fontSize:12, color:T.gray400, marginBottom:8 }}>Login dengan Google untuk melihat & menyimpan backup di cloud.</div>
            )}
            {backupLoading && <div style={{ fontSize:13, color:T.gray400 }}>Memuat...</div>}
            {!backupLoading && user && backupList.length === 0 && (
              <div style={{ fontSize:13, color:T.gray400 }}>Belum ada backup cloud tersimpan.</div>
            )}
            {!backupLoading && backupList.length > 0 && (
              <div style={{ maxHeight:260, overflow:"auto", border:`1px solid ${T.gray200}`, borderRadius:8 }}>
                {backupList.map(b => (
                  <div key={b.key} style={{ display:"flex", alignItems:"center", justifyContent:"space-between",
                    padding:"10px 12px", borderBottom:`1px solid ${T.gray100}`, fontSize:13 }}>
                    <div>
                      <div style={{ fontWeight:600, color:T.gray800 }}>{b.key}</div>
                      <div style={{ fontSize:11, color:T.gray400 }}>{b.reason || "—"} · {b.ts ? new Date(b.ts).toLocaleString("id-ID") : "-"}</div>
                    </div>
                    <div style={{ display:"flex", gap:6 }}>
                      <Btn size="sm" variant="secondary" icon={unduhBackupKey === b.key ? Icon.refresh : Icon.download} disabled={!!unduhBackupKey}
                        onClick={async () => {
                          setUnduhBackupKey(b.key);
                          try { const data = await muatIsiBackup(b.key); await downloadJSON(`gwg_backup_${b.key}.json`, { ...b, data }); }
                          catch (e) { alert("Gagal mengunduh isi backup dari server: " + (e?.message || e)); }
                          setUnduhBackupKey(null);
                        }} />
                      <Btn size="sm" variant="danger" onClick={() => { setRestoreTarget(b); setRestoreConfirmText(""); }}>Pulihkan</Btn>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display:"flex", justifyContent:"flex-end", marginTop:18 }}>
              <Btn variant="secondary" onClick={()=>setShowBackup(false)}>Tutup</Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* KONFIRMASI RESTORE — backup akan MENGGANTI seluruh data saat ini,
          jadi perlu konfirmasi ketat sama seperti Reset. */}
      {kemajuanRestore && (
        <div role="alert" style={{ position:"fixed", inset:0, zIndex:3000, background:"rgba(0,0,0,.65)", display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
          <div style={{ background:"#fff", color:"#111", borderRadius:12, padding:20, maxWidth:360, width:"100%", textAlign:"center", fontSize:13, lineHeight:1.6 }}>
            <div style={{ fontWeight:700, fontSize:15, marginBottom:8 }}>Memulihkan data…</div>
            <progress max={Math.max(kemajuanRestore.total, 1)} value={Math.min(kemajuanRestore.tersimpan, kemajuanRestore.total)} style={{ width:"100%" }} />
            <div>Tersimpan {Math.min(kemajuanRestore.tersimpan, kemajuanRestore.total).toLocaleString("id-ID")} dari ±{kemajuanRestore.total.toLocaleString("id-ID")}</div>
            <div>Jangan tutup atau refresh aplikasi sampai muncul pesan hasil.</div>
          </div>
        </div>
      )}
      {restoreTarget && isAdmin && (
        <Modal title={<><Icon.warning size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Pulihkan dari Backup</>} onClose={()=>{ setRestoreTarget(null); setRestoreConfirmText(""); }}>
          <div style={{ textAlign:"center", padding:"8px 0 20px" }}>
            <div style={{ display:"flex", justifyContent:"center", marginBottom:12, color:T.orange }}><Icon.warning size={40} strokeWidth={1.75} /></div>
            <div style={{ fontSize:15, fontWeight:600, color:T.gray800, marginBottom:8 }}>
              Pulihkan data dari backup <b>{restoreTarget.key}</b>?
            </div>
            <div style={{ fontSize:13, color:T.gray400, marginBottom:16 }}>
              Seluruh data <b>saat ini</b> akan <b>diganti</b> dengan isi backup ini. Data yang diinput setelah backup dibuat (termasuk tahun baru) akan hilang. Tindakan ini tidak bisa dibatalkan.
              Disarankan membuat backup data saat ini dulu sebelum melanjutkan (tombol "Unduh Backup Sekarang" di menu sebelumnya).
            </div>
      {restoreTarget.tidakAda?.length > 0 && (
              <div style={{ fontSize:12, color:T.orange, marginBottom:16, textAlign:"left" }}>
                Tidak ada di file ini, jadi <b>tidak akan diubah</b>: {restoreTarget.tidakAda.join(", ")}.
              </div>
            )}
            <div style={{ fontSize:13, color:T.gray800, marginBottom:8, textAlign:"left" }}>
              Ketik <b>PULIHKAN</b> di kolom bawah untuk mengonfirmasi:
            </div>
            <input
              type="text"
              value={restoreConfirmText}
              onChange={(e)=>setRestoreConfirmText(e.target.value)}
              placeholder="Ketik PULIHKAN"
              autoFocus
              style={{ width:"100%", boxSizing:"border-box", padding:"10px 12px", fontSize:14,
                border:`1px solid ${T.gray200}`, borderRadius:8, marginBottom:20, textAlign:"center",
                fontFamily:"inherit", letterSpacing:1 }}
            />
            <div style={{ display:"flex", gap:10, justifyContent:"center" }}>
              <Btn variant="secondary" onClick={()=>{ setRestoreTarget(null); setRestoreConfirmText(""); }}>Batal</Btn>
              <Btn
                variant="danger"
                disabled={restoreConfirmText.trim().toUpperCase() !== "PULIHKAN" || restoring}
                onClick={async ()=>{
                  if (!isAdmin || restoreConfirmText.trim().toUpperCase() !== "PULIHKAN" || restoring) return;
                  setRestoring(true);
                  let isiBackup;
                  try { isiBackup = restoreTarget.dariFile ? restoreTarget.data : await muatIsiBackup(restoreTarget.key); }
                  catch (e) { setRestoring(false); alert("Restore DIBATALKAN: gagal membaca isi backup dari server (" + (e?.message || e) + "). Data tidak diubah."); return; }
                  if (!isiBackup || Object.keys(isiBackup).length === 0) { setRestoring(false); alert("Restore DIBATALKAN: isi backup kosong atau tidak terbaca. Data tidak diubah."); return; }
                  const lengkap = restoreTarget.versi === 2;
                  const result = await restoreBackup(isiBackup, { hanyaYangAda: !!restoreTarget.dariFile, lengkap, kunciSumber: restoreTarget.key,
                    ...(lengkap && restoreTarget.jurnalUmumDikecualikan === false && !restoreTarget.dariFile ? { jurnalDisertakan: true } : {}) });
                  setRestoring(false);
                  setRestoreTarget(null);
                  setRestoreConfirmText("");
                  setShowBackup(false);
                  if (result?.ok && result.message) alert(result.message);
                  if (result && result.ok === false) {
                    alert("Restore SEBAGIAN gagal!\n\n" + result.message);
                  } else {
                    alert("Restore berhasil. Data toko/kontrol besar mungkin perlu beberapa detik untuk tampil sepenuhnya — tunggu status sinkron selesai sebelum menutup aplikasi.");
                  }
                }}
              >
                {restoring ? "Memulihkan..." : "Ya, Pulihkan Sekarang"}
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* RESET CONFIRM — hanya bisa dibuka oleh Admin (tombol disembunyikan
          untuk role lain), DAN sebagai pengaman kedua, eksekusi resetDB()
          tetap dicek ulang isAdmin di sini, bukan hanya mengandalkan tombol
          yang tersembunyi di UI.
          VERIFIKASI 2 TAHAP:
          - Tahap 1: Admin wajib mengisi alasan reset (mencegah pencet tidak sengaja)
          - Tahap 2: Ketik frasa "HAPUS PERMANEN" persis (lebih susah terpencet sembarangan) */}
      {showReset && isAdmin && (
        <Modal title={<><Icon.warning size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Reset Database — Langkah {resetStep} dari 2</>}
          onClose={()=>{ setShowReset(false); setResetConfirmText(""); setResetStep(1); setResetAlasan(""); }}>
          <div style={{ padding:"4px 0 8px" }}>

            {/* Langkah 1: Isi alasan reset */}
            {resetStep === 1 && (
              <div style={{ textAlign:"center" }}>
                <div style={{ display:"flex", justifyContent:"center", marginBottom:12, color:T.gray600 }}><Icon.lock size={40} strokeWidth={1.75} /></div>
                <div style={{ fontSize:15, fontWeight:700, color:T.gray800, marginBottom:8 }}>
                  Langkah 1: Konfirmasi Identitas & Alasan
                </div>
                <div style={{ fontSize:13, color:T.gray400, marginBottom:16, textAlign:"left",
                  background:T.redLt, border:`1px solid #FCA5A5`, borderRadius:8, padding:"12px 14px" }}>
                  <b style={{ color:T.red, display:"inline-flex", alignItems:"center", gap:5 }}><Icon.warning size={14} strokeWidth={2}/> Peringatan Keras:</b> Tindakan ini akan menghapus
                  <b> seluruh data</b> (toko, rute, wilayah, produk, kontrol, jurnal, kas, dan tabel transaksi lain;
                  daftar <b>pengguna tidak ikut dihapus</b>)
                  {user && <span> termasuk <b>data cloud Firebase</b></span>} secara <b>permanen</b> dan
                  tidak dapat dibatalkan. Sistem membuat backup lengkap (termasuk jurnal) lebih dulu — kalau backup itu gagal,
                  reset dibatalkan dan tidak ada yang dihapus.
                </div>
                <div style={{ textAlign:"left", marginBottom:14 }}>
                  <div style={{ fontSize:12, fontWeight:600, color:T.gray600, marginBottom:5 }}>
                    Alasan Reset <span style={{ color:T.red }}>*</span>
                  </div>
                  <textarea
                    value={resetAlasan}
                    onChange={e=>setResetAlasan(e.target.value)}
                    placeholder="Tulis alasan reset secara jelas (misal: migrasi data baru, perbaikan struktur, dll)..."
                    rows={3}
                    style={{ width:"100%", boxSizing:"border-box", padding:"10px 12px", fontSize:13,
                      border:`1.5px solid ${T.gray200}`, borderRadius:8, fontFamily:"inherit", resize:"vertical" }}
                  />
                  <div style={{ fontSize:11, color:T.gray400, marginTop:3 }}>
                    Wajib diisi minimal 10 karakter. Alasan akan dicatat di log backup otomatis.
                  </div>
                </div>
                <div style={{ display:"flex", gap:10, justifyContent:"center" }}>
                  <Btn variant="secondary" onClick={()=>{ setShowReset(false); setResetAlasan(""); setResetStep(1); }}>Batal</Btn>
                  <Btn variant="danger" icon={Icon.arrowRight}
                    disabled={resetAlasan.trim().length < 10}
                    onClick={()=>{ if(resetAlasan.trim().length >= 10) setResetStep(2); }}>
                    Lanjut ke Langkah 2
                  </Btn>
                </div>
              </div>
            )}

            {/* Langkah 2: Ketik frasa konfirmasi */}
            {resetStep === 2 && (
              <div style={{ textAlign:"center" }}>
                <div style={{ display:"flex", justifyContent:"center", marginBottom:12, color:T.red }}><Icon.danger size={40} strokeWidth={1.75} /></div>
                <div style={{ fontSize:15, fontWeight:700, color:T.red, marginBottom:8 }}>
                  Langkah 2: Konfirmasi Penghapusan Permanen
                </div>
                <div style={{ background:T.redLt, border:`1px solid #FCA5A5`, borderRadius:8,
                  padding:"10px 14px", marginBottom:16, fontSize:13, textAlign:"left" }}>
                  <div style={{ fontWeight:700, color:T.red, marginBottom:4 }}>Alasan yang Anda isi:</div>
                  <div style={{ color:T.gray800, fontStyle:"italic" }}>"{resetAlasan}"</div>
                </div>
                <div style={{ fontSize:13, color:T.gray800, marginBottom:8, textAlign:"left" }}>
                  Ketik <b style={{ color:T.red, letterSpacing:1 }}>HAPUS PERMANEN</b> di kolom bawah untuk mengonfirmasi:
                </div>
                <input
                  type="text"
                  value={resetConfirmText}
                  onChange={(e)=>setResetConfirmText(e.target.value)}
                  placeholder="Ketik: HAPUS PERMANEN"
                  autoFocus
                  style={{ width:"100%", boxSizing:"border-box", padding:"10px 12px", fontSize:14,
                    border:`2px solid ${resetConfirmText.trim().toUpperCase()==="HAPUS PERMANEN"?T.red:T.gray200}`,
                    borderRadius:8, marginBottom:20, textAlign:"center",
                    fontFamily:"inherit", letterSpacing:2, background:T.redLt }}
                />
                <div style={{ display:"flex", gap:10, justifyContent:"center" }}>
                  <Btn variant="secondary" icon={Icon.arrowLeft} onClick={()=>{ setResetStep(1); setResetConfirmText(""); }}>Kembali</Btn>
                  <Btn
                    variant="danger"
                    icon={Icon.danger}
                    disabled={resetConfirmText.trim().toUpperCase() !== "HAPUS PERMANEN" || resetting}
                    onClick={async ()=>{
                      if (!isAdmin || resetConfirmText.trim().toUpperCase() !== "HAPUS PERMANEN" || resetting) return;
                      setResetting(true);
                      const hasil = await resetDB();
                      setResetting(false);
                      // Reset sekarang async & bisa DIBATALKAN/BERHENTI (backup pengaman gagal,
                      // antrean belum terkirim, atau ada path yang ditolak). Tampilkan alasannya
                      // dan biarkan modal terbuka — jangan pura-pura berhasil.
                      if (!hasil?.ok) { alert("Reset tidak selesai:\n\n" + (hasil?.message || "tidak diketahui")); return; }
                      setShowReset(false);
                      setResetConfirmText("");
                      setResetStep(1);
                      setResetAlasan("");
                    }}
                  >
                    {resetting ? "Menghapus..." : "Ya, Reset Permanen Sekarang"}
                  </Btn>
                </div>
                <div style={{ marginTop:12, fontSize:11, color:T.gray400 }}>
                  Backup pengaman lengkap dibuat dulu; reset dibatalkan kalau backup itu gagal.
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
