import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { produkDititip } from "../../lib/produkDititip";
import { TANGGUNGAN_RUSAK, tanggunganRusak, nilaiRusak, totalPcsRusak, rencanaPiutangRusak, rusakButuhTinjauan } from "../../lib/rusakTanggungan";
import { ambilLokasi, urlPeta } from "../../lib/lokasi";
import { adaFotoDraft } from "../../lib/wajibFoto";
import { Badge, Btn, BulkActionBar, Card, ConfirmDelete, ExportMenu, FilterBar, ImportMenu, Input, InputTeks, Modal, SearchableSelect, StatCard, Table } from "../../components/ui";
import { TabToko } from "../../features/toko/TabToko";
import { useDB } from "../../hooks/useDB";
import { exportExcel } from "../../lib/exportUtils";
import { statusSetelahPenjualan } from "../../lib/statusKunjungan";
import { fmt, fmtRp, nextKodeCounter, genUniqueId, naturalCompare, normTxt, sortProdukByUrutan, fmtDash, nilaiInput, tglLokal } from "../../lib/format";
import { rentangSiklusDenganDraft, computeSiklusSegmentsPerWilayah, appendStatusHistory, buatEntriStokAwalToko, SUMBER_STOK_AWAL_TOKO, recalcTokoStok as recalcTokoStokShared, buildProdukFlagUpdates as buildProdukFlagUpdatesShared } from "../../lib/dataHelpers";
import { alasanTakBisaEdit, perubahanSales } from "../../lib/editKontrolSales.js";
import { isPeriodeTerkunci, bulanKeyOf } from "../../lib/neracaHelpers";
import {
  hitungDeltaTagihanLama, perubahanTerbayar, ringkasPiutangToko,
  ringkasanUangKontrol, uangDiterimaBaris, piutangRusakBaris,
} from "../../lib/tagihanLamaHelpers";
import { downloadKontrolTemplate } from "../../lib/importUtils";
import { tanggalImport, cariTokoImport, entriImport, sinkronTokoSetelahImport } from "../../lib/importKontrol";
import { bangunBarisJurnalKontrol, bangunBarisJurnalPenjualanLuar } from "../../lib/akuntansiHelpers";
import { CATATAN_STATUS, T } from "../../theme/tokens";
import { namaWilayah, wilayahPengguna } from "../../lib/wilayahAkses";
import { usePersistedState } from "../../hooks/usePersistedState";
import { hariIniLokal } from "../../lib/analitikToko";
import { urutkanKontrol, bangunIndeksKontrol, saringKontrol, indeksKontrolPerToko, hitungTokoPerRute, ringkasanPerTanggal, hitungRingkasanProduk } from "../../lib/kontrolFilter";
import { Icon, StatusDot } from "../../theme/icons.jsx";
import { KirimWaKontrol } from "../../components/KirimWaKontrol";
import { bolehKirimWa, teksWaKontrol, teksWaLuar, teksWaMassal } from "../../lib/waKontrol";
import { KirimWaMassal } from "../../components/KirimWaMassal";
import { FotoKunjunganInput, FotoKunjunganGaleri, FotoTokoBaruInput } from "../../components/FotoKunjungan";
import { tambahFotoAntrean, tambahFotoTokoAntrean, fotoAktif, SLOT_KEYS, fieldFoto } from "../../lib/fotoKunjungan";

// Array kosong BERSAMA (stabil antar render) supaya useMemo yang bergantung padanya tidak
// dianggap berubah tiap render.
const ARR_KOSONG = Object.freeze([]);
// Gaya teks ekspor WhatsApp per Status Kunjungan ("" = Terjual normal).
// WhatsApp hanya punya: tebal, miring, coret, monospace.
const WA_GAYA_STATUS = {
  "":      { waGaya: "tebal",       waKet: "Terjual" },
  terjual: { waGaya: "miring",      waKet: "Tidak Terjual" },
  tutup:   { waGaya: "coret",       waKet: "Toko Tutup" },
  masalah: { waGaya: "mono",        waKet: "Bermasalah" },
  manual:  { waGaya: "tebalmiring", waKet: "Isi Manual" },
};

function TabKontrolImpl({ db, addRecord, updateRecord, deleteRecord, save, salesWilayahIds, isManajer, loadedKontrolYears, availableKontrolYears, initialQuery, dataStillSyncing, postJurnal, voidJurnal, createdBy, bolehFotoToko, bolehTambahToko, bolehTentukanRusak, tanpaPersetujuan, harusLokasi, harusFoto }) {
  const isSalesRestricted = Array.isArray(salesWilayahIds); // null = Admin/Manajer (semua wilayah)
  // Admin bisa mematikan persetujuan per Sales (tab Pengguna). Batas wilayah & hak lain TIDAK ikut berubah.
  const butuhPersetujuan = isSalesRestricted && !tanpaPersetujuan;
  const bolehWilayah = useCallback(
    (wilayahId) => !isSalesRestricted || salesWilayahIds.includes(wilayahId),
    [isSalesRestricted, salesWilayahIds]);
  // Sales dengan satu wilayah: langsung terpilih & terkunci. Lebih dari satu: bisa memilih di antaranya.
  const wilayahDefault = isSalesRestricted && salesWilayahIds.length === 1 ? salesWilayahIds[0] : "";
  const bisaPilihWilayah = !isSalesRestricted || salesWilayahIds.length > 1;
  const ruteScope = useMemo(() => (db.rute||[]).filter(r => bolehWilayah(r.wilayahId)), [db.rute, bolehWilayah]);
  const tokoScope = useMemo(() => {
    if (!isSalesRestricted) return db.toko||[];
    const ids = new Set(ruteScope.map(r => r.id));
    return (db.toko||[]).filter(t => ids.has(t.ruteId));
  }, [db.toko, ruteScope, isSalesRestricted]);
  // Foto master toko: Admin/Manajer selalu boleh; Sales hanya kalau Admin memberi izin (sama dengan Master Toko).
  const bisaUbahFotoToko = !isSalesRestricted || !!bolehFotoToko;
  // Tambah toko cepat: Admin/Manajer selalu boleh; Sales hanya kalau Admin memberi izin (pengguna.bolehTambahToko),
  // dan hanya ke rute di wilayah tugasnya dengan status Aktif/Baru (rules v23).
  const bisaTambahToko = !isSalesRestricted || !!bolehTambahToko;
  const [fotoTokoBaru, setFotoTokoBaru] = useState(null); // File mentah, terpisah dari tambahTokoForm
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({ tokoId:"", tanggal:"", catatanStatus:"", catatan:"" });
  // Foto kunjungan (File mentah) sengaja state TERPISAH: `submit()` mem-spread `{...form}` ke record RTDB,
  // jadi File tidak boleh ikut tersimpan di `form`.
  const [fotoDraft, setFotoDraft] = useState({});
  const [fotoLuar, setFotoLuar] = useState({});
  const [waMassal, setWaMassal] = useState(null); // daftar bagian teks
  const [kirimWa, setKirimWa] = useState(null); // { id, jumlahFoto, luar }
  const [bersihFotoModal, setBersihFotoModal] = useState(false); // Admin/Manajer: lepas token foto kontrol per bulan
  const [bersihFotoBulan, setBersihFotoBulan] = useState("");
  // Jika Sales dengan wilayah terkunci, filter modal otomatis menggunakan wilayah Sales
  const [modalFilter, setModalFilter] = useState({ wilayahId: wilayahDefault, ruteId:"" });
  // Filter tambahan di dropdown Toko modal Kontrol: kalau aktif, cuma
  // tampilkan toko yang punya badge 🔴/🟠 (belum ada kontrol berhasil di
  // siklus berjalan) — mempermudah menyisir toko yang masih perlu dikunjungi.
  // ✅ PERSISTEN: filter & pencarian tab ini disimpan ke localStorage supaya
  // tetap sama setelah refresh / app dibuka ulang, bukan balik ke default.
  // ✅ FIX filter hilang setelah restart: TabKontrol juga ditanam di Tab Rekap (panel "Cari Toko",
  // ditandai prop initialQuery). Dua instance memakai kunci localStorage yang SAMA, jadi instance
  // di Rekap menimpa filter instance utama (q diganti query Rekap, wilayah/rute/bulan ditimpa
  // salinan lama). Instance yang ditanam tidak lagi membaca/menulis penyimpanan.
  const embedded = initialQuery !== undefined;
  const [hanyaBelumKontrol, setHanyaBelumKontrol] = usePersistedState("kontrol.hanyaBelumKontrol", false, !embedded);
  // Sales Pelapor di modal Tambah Kontrol terisi OTOMATIS sesuai wilayah toko yang
  // dipilih (lihat salesPerWilayah). Ref ini menandai kalau admin sudah mengetik/
  // mengubah nama itu sendiri, supaya pindah toko/wilayah tidak menimpa ketikannya.
  const [produkTambahan, setProdukTambahan] = useState([]);
  const [luarRuteModal, setLuarRuteModal] = useState(false);
  useEffect(() => { setProdukTambahan([]); }, [form.tokoId, modal]);
  useEffect(() => {
    sesiAmbilRef.current += 1;
    sedangAmbilRef.current = false;
    setMencariLokasi(false);
  }, [modal, luarRuteModal, form.tokoId]);
  const salesManualRef = useRef(false);
  // Tag lokasi: GPS diambil saat Simpan, lalu submit versi TERBARU (lewat ref) dipanggil,
  // supaya tidak memakai db/form lama yang tertangkap sebelum menunggu GPS.
  const [mencariLokasi, setMencariLokasi] = useState(false);
  const sedangAmbilRef = useRef(false);
  const sesiAmbilRef = useRef(0); // naik setiap form ditutup/diganti → penyimpanan yang menunggu GPS dibatalkan
  const submitRef = useRef(null);
  const submitLuarRef = useRef(null);
  // Sama seperti di atas, untuk modal Penjualan Luar Rute: "Dicatat Oleh" terisi otomatis
  // dari sales bertugas di wilayah yang dipilih, kecuali admin sudah mengetik sendiri.
  const salesLuarManualRef = useRef(false);
  const [filterLive, setFilter] = usePersistedState("kontrol.filter", { wilayahId: wilayahDefault, ruteId:"", bulan:"", tanggal:"", dari:"", sampai:"", salesPelapor:"", q:initialQuery||"",
    // ✅ Filter "Belum Dikontrol Hari Ini": cek tanggal tertentu (default hari ini),
    // tampilkan hanya toko yang BELUM ada entri kontrol pada tanggal tsb,
    // padahal toko lain di rute yang sama sudah.
    cekTanggal: hariIniLokal(), hanyaBelumHariIni: false,
    // ✅ Filter tambahan supaya lebih gampang ketemu kesalahan input:
    // status catatan kunjungan (Tutup/Tidak Terjual/Bermasalah/Isi Manual),
    // dan rentang jumlah penjualan (total pcs semua produk per entri).
    catatanStatus:"", minJumlah:"", maxJumlah:"",
    // ✅ Filter "Kunjungan Berulang": toko yang dikunjungi >1× dalam siklus
    // yang sama (tutup/perlu diulang, dobel input, dsb).
    kunjunganBerulang:false,
    // ✅ Filter "Setoran Kurang Belum Tercatat Piutang": entri yang nominal
    // disetornya lebih kecil dari estimasi TAPI belum sempat tercatat
    // sebagai Piutang di Neraca Keuangan — bisa terjadi kalau pengajuan
    // Sales auto-approve lewat 24 jam tanpa sempat ditinjau Admin/Manajer
    // (yang satu-satunya jalur boleh menulis ke modul Piutang).
    piutangBelumTercatat:false }, !embedded);
  // `filterLive` = nilai yang SEDANG dipilih/diketik (dipakai kolom filter agar langsung
  // responsif); `filter` = versi "ditunda" yang dipakai semua hitungan berat turunan
  // (daftar hasil, ringkasan, dropdown rute, dst.). React menyelesaikan render ringan dulu
  // (dropdown menutup, huruf muncul), baru menghitung ulang daftar di prioritas rendah —
  // inilah yang menghilangkan jeda saat memilih Wilayah.
  const filter = useDeferredValue(filterLive);
  const [viewMode, setViewMode] = usePersistedState("kontrol.viewMode", "table", !embedded); // table | monthly
  // ✅ Diagnostik Cakupan Kontrol: kartu ringkas default tertutup (biar tidak
  // mengganggu tampilan harian), daftar rincian toko baru dimuat saat dibuka.
  const [diagnostikOpen, setDiagnostikOpen] = useState(false);
  // ✅ Ringkasan Tanggal Kontrol: kartu collapsible yang menampilkan
  // tanggal-tanggal (dalam Bulan/Wilayah/Rute yang sedang difilter) yang
  // punya entri Kontrol, beserta Rute & Wilayah yang dikontrol di tanggal
  // tsb — mempermudah menelusuri data Kontrol yang sudah berlalu tanpa
  // harus tebak-tebak tanggal satu-satu.
  const [ringkasanTanggalOpen, setRingkasanTanggalOpen] = useState(false);
  const [diagnostikShowList, setDiagnostikShowList] = useState(false);
  const [diagnostikGroupBy, setDiagnostikGroupBy] = usePersistedState("kontrol.diagnostikGroupBy", "wilayah", !embedded); // "wilayah" | "rute"
  // ✅ Filter khusus daftar/ekspor di kartu Diagnostik Cakupan Kontrol — terpisah
  // dari filter utama tab, supaya bisa saring per Wilayah/Rute + cari nama/kode
  // toko sebelum kirim daftar "belum dikontrol" ke sales tertentu.
  const [diagnostikFilterWilayahId, setDiagnostikFilterWilayahId] = usePersistedState("kontrol.diagnostikFilterWilayahId", "", !embedded);
  const [diagnostikFilterRuteId, setDiagnostikFilterRuteId] = usePersistedState("kontrol.diagnostikFilterRuteId", "", !embedded);
  const [diagnostikSearchQ, setDiagnostikSearchQ] = usePersistedState("kontrol.diagnostikSearchQ", "", !embedded);
  // ✅ Mode "Rentang Waktu": selain "belum pernah SAMA SEKALI", tambahkan opsi
  // "tidak dikontrol dalam N hari terakhir" — menangkap toko yang PERNAH
  // dikontrol tapi sudah lama tidak dikunjungi lagi (kasus ini tidak kena
  // filter "belum pernah" karena secara historis pernah ada entrinya).
  const [diagnostikMode, setDiagnostikMode] = usePersistedState("kontrol.diagnostikMode", "never", !embedded); // "never" | "rentang"
  const [diagnostikRentangHari, setDiagnostikRentangHari] = usePersistedState("kontrol.diagnostikRentangHari", 30, !embedded);

  // ✅ Pilihan wilayah tersimpan (mis. sisa sesi Admin di perangkat yang sama, atau wilayah
  // Sales baru diubah Admin) yang di luar wilayah tugas dikembalikan ke default. Datanya sendiri
  // sudah disaring lewat ruteScope/tokoScope/enriched, ini supaya tampilan filternya konsisten.
  useEffect(() => {
    if (!isSalesRestricted) return;
    if (filter.wilayahId && !bolehWilayah(filter.wilayahId)) setFilter(f => ({ ...f, wilayahId: wilayahDefault, ruteId:"" }));
    if (diagnostikFilterWilayahId && !bolehWilayah(diagnostikFilterWilayahId)) setDiagnostikFilterWilayahId(wilayahDefault);
    if (modalFilter.wilayahId && !bolehWilayah(modalFilter.wilayahId)) setModalFilter({ wilayahId: wilayahDefault, ruteId:"" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSalesRestricted, bolehWilayah, filter.wilayahId]);
  // ✅ Edit nama toko langsung dari modal Tambah/Edit Kontrol — untuk kasus
  // nama toko ternyata salah ketik dan baru ketahuan saat kunjungan berikutnya.
  // Cuma Manajer/Admin (field master toko, bukan operasional seperti Sales).
  const [renameToko, setRenameToko] = useState(null); // { tokoId, value }

  // ✅ AUTO-APPROVE: pengajuan Penyesuaian Stok dari Sales yang sudah lewat
  // 24 jam (autoApproveAt) dan belum ditolak, otomatis disetujui sendiri.
  // Dicek sekali tiap kali tab ini dibuka/data penyesuaian berubah — cukup
  // untuk pemakaian normal (app dibuka rutin tiap hari oleh Admin/Manajer).
  useEffect(() => {
    if (embedded) return; // proses otomatis cukup dijalankan instance utama
    // 🔒 FIX (audit): auto-approve HANYA boleh jalan di perangkat Admin/Manajer.
    // Rules Firebase menolak Sales mengubah status ke "disetujui" (butuh peran
    // Admin/Manajer, atau field diterimaServerAt yang tidak pernah ditulis klien),
    // jadi di perangkat Sales tulisan ini PASTI ditolak -> banner "perubahan
    // DITOLAK server". isManajer sudah mencakup Admin. Ia juga masuk dependency
    // supaya efek jalan ulang begitu peran selesai dimuat (sempat "Viewer"
    // sesaat setelah buka app, sebelum db.pengguna tersinkron).
    if (!isManajer) return;
    const now = Date.now();
      // 🔒 Rules v15: periode yang sudah ditutup buku TIDAK boleh berubah status.
      // Entri menunggu di bulan terkunci dibiarkan (tidak di-auto-approve) sampai
      // kuncinya dibuka — kalau dipaksa, server menolak dan banner penolakan muncul.
    // Catatan stok awal toko (sumber "stok-awal-toko") bukan pengajuan: langsung
    // disetujui diam-diam tanpa menunggu 24 jam & tanpa muncul di banner.
    const expired = (db.penyesuaian||[]).filter(pz =>
      pz.status === "menunggu"
      && (pz.sumber === SUMBER_STOK_AWAL_TOKO || (pz.autoApproveAt && pz.autoApproveAt <= now))
      && !isPeriodeTerkunci(db.tutupBuku || [], pz.tanggal)
    );
    if (expired.length === 0) return;
    const expiredIds = new Set(expired.map(pz=>pz.id));
    // ✅ FIX BUG sama seperti setujuiPenyesuaian: dulu recalcTokoStok dipanggil
    // lewat setTimeout(...,300) yang closure-nya tetap membaca db.penyesuaian
    // LAMA (status masih "menunggu") berapa pun lama ditunggu, jadi stok
    // Master Toko tidak pernah ter-update walau auto-approve ini seharusnya
    // "diam-diam menyetujui" — paling berbahaya karena jalan otomatis tanpa
    // ada yang mengklik apa pun. Sekarang list yang sudah mencerminkan status
    // baru dibangun eksplisit & dipakai langsung, sinkron.
    const updatedPenyesuaian = (db.penyesuaian||[]).map(pz =>
      expiredIds.has(pz.id) ? { ...pz, status:"disetujui", disetujuiOleh: pz.sumber === SUMBER_STOK_AWAL_TOKO ? "Otomatis (stok awal toko)" : "Otomatis (24 jam)" } : pz
    );
    expired.forEach(pz => {
      updateRecord("penyesuaian", pz.id, { status: "disetujui", disetujuiOleh: pz.sumber === SUMBER_STOK_AWAL_TOKO ? "Otomatis (stok awal toko)" : "Otomatis (24 jam)" });
    });
    const tokoIds = [...new Set(expired.map(pz=>pz.tokoId))];
    tokoIds.forEach(tid => recalcTokoStok(tid, undefined, updatedPenyesuaian));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.penyesuaian, db.tutupBuku, isManajer]);

  // ✅ AUTO-APPROVE: pengajuan Kontrol Bulanan (Tambah Kontrol / Stok Awal)
  // dari Sales — SAMA PERSIS alurnya dengan Penyesuaian Stok di atas, supaya
  // logika kedua tombol ("Penyesuaian Stok" & "Tambah Kontrol") konsisten:
  // status "menunggu" otomatis jadi "disetujui" begitu lewat 24 jam kalau
  // tidak ditinjau/ditolak Admin/Manajer duluan.
  useEffect(() => {
    if (embedded) return; // proses otomatis cukup dijalankan instance utama
    // 🔒 FIX (audit): auto-approve HANYA boleh jalan di perangkat Admin/Manajer.
    // Rules Firebase menolak Sales mengubah status ke "disetujui" (butuh peran
    // Admin/Manajer, atau field diterimaServerAt yang tidak pernah ditulis klien),
    // jadi di perangkat Sales tulisan ini PASTI ditolak -> banner "perubahan
    // DITOLAK server". isManajer sudah mencakup Admin. Ia juga masuk dependency
    // supaya efek jalan ulang begitu peran selesai dimuat (sempat "Viewer"
    // sesaat setelah buka app, sebelum db.pengguna tersinkron).
    if (!isManajer) return;
    const now = Date.now();
      // 🔒 Rules v15: periode yang sudah ditutup buku TIDAK boleh berubah status.
      // Entri menunggu di bulan terkunci dibiarkan (tidak di-auto-approve) sampai
      // kuncinya dibuka — kalau dipaksa, server menolak dan banner penolakan muncul.
    const expired = (db.kontrol||[]).filter(k =>
      k.status === "menunggu" && k.autoApproveAt && k.autoApproveAt <= now
      && !rusakButuhTinjauan(k, db.produk || []) // produk rusak dibayar: wajib ditinjau manual
      && !isPeriodeTerkunci(db.tutupBuku || [], k.tanggal)
    );
    if (expired.length === 0) return;
    const expiredIds = new Set(expired.map(k=>k.id));
    // ✅ FIX BUG sama seperti auto-approve Penyesuaian Stok di atas — list
    // eksplisit, bukan setTimeout+db basi. Ini persis kasus yang dilaporkan:
    // Sales ajukan Stok Awal, disetujui (manual atau auto 24 jam), ceklis
    // produk muncul (jalur itu tidak kena bug ini) tapi angka stok di
    // "Daftar Stok Produk per Toko" tetap 0 karena recalcTokoStok lama
    // mengabaikan entri yang statusnya (di closure basi) masih "menunggu".
    const updatedKontrol = (db.kontrol||[]).map(k =>
      expiredIds.has(k.id) ? { ...k, status:"disetujui", disetujuiOleh:"Otomatis (24 jam)" } : k
    );
    expired.forEach(k => {
      // tindakLanjut: jurnal, piutang setoran, piutang produk rusak, dan tagihan lama diproses efek
      // `tindakLanjut` di bawah, SATU entri per putaran dengan data terbaru. Memanggil sinkronisasi itu
      // langsung di loop ini memakai saldo piutang basi (alokasi tagihan lama bisa dobel untuk toko yang sama).
      // Entri produk rusak dibayar tidak pernah sampai sini: dikecualikan dari persetujuan otomatis.
      updateRecord("kontrol", k.id, { status: "disetujui", disetujuiOleh: "Otomatis (24 jam)", tindakLanjut: true });
    });
    const tokoIds = [...new Set(expired.map(k=>k.tokoId))];
    tokoIds.forEach(tid => {
      recalcTokoStok(tid, updatedKontrol);
      // ✅ FIX (audit): sebelumnya pakai .find() — cuma mengambil SATU entri
      // expired pertama yang ketemu untuk toko ini. Kalau sebuah toko punya
      // LEBIH DARI SATU pengajuan Kontrol Bulanan yang expired bersamaan
      // dalam batch auto-approve yang sama (mis. Admin tidak buka app
      // berminggu-minggu, beberapa bulan kontrol dari toko yang sama semua
      // lewat 24 jam sekaligus), ceklis "Produk yang Dijual" di Master Toko
      // cuma disinkron dari SALAH SATU entri saja — perubahan produk dari
      // entri expired lainnya untuk toko itu diam-diam terlewat. Sekarang
      // proses SEMUA entri expired milik toko ini, urut tanggal (sama
      // seperti urutan kronologis yang dipakai recalcTokoStok), supaya
      // hasil akhirnya konsisten seperti kalau tiap entri disetujui manual
      // satu-satu secara berurutan.
      const entriesForToko = updatedKontrol
        .filter(k => k.tokoId===tid && expiredIds.has(k.id))
        .sort((a,b) => (a.tanggal||"").localeCompare(b.tanggal||"") || (a.id||"").localeCompare(b.id||""));
      entriesForToko.forEach(entri => syncProdukIdsDariStokKontrol(tid, entri));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.kontrol, db.tutupBuku, isManajer]);

  // ✅ AUTO-APPROVE: pengajuan Tarik/Non-Aktifkan Toko dari Sales — sama
  // seperti dua alur di atas, otomatis "disetujui" lewat 24 jam kalau tidak
  // ditinjau/ditolak Admin/Manajer duluan. Begitu disetujui, terapkan efeknya
  // ke Master Toko (status Non-Aktif, ceklis produk, stok) — lihat
  // terapkanPenarikanToko().
  useEffect(() => {
    if (embedded) return; // proses otomatis cukup dijalankan instance utama
    // 🔒 FIX (audit): auto-approve HANYA boleh jalan di perangkat Admin/Manajer.
    // Rules Firebase menolak Sales mengubah status ke "disetujui" (butuh peran
    // Admin/Manajer, atau field diterimaServerAt yang tidak pernah ditulis klien),
    // jadi di perangkat Sales tulisan ini PASTI ditolak -> banner "perubahan
    // DITOLAK server". isManajer sudah mencakup Admin. Ia juga masuk dependency
    // supaya efek jalan ulang begitu peran selesai dimuat (sempat "Viewer"
    // sesaat setelah buka app, sebelum db.pengguna tersinkron).
    if (!isManajer) return;
    const now = Date.now();
      // 🔒 Rules v15: periode yang sudah ditutup buku TIDAK boleh berubah status.
      // Entri menunggu di bulan terkunci dibiarkan (tidak di-auto-approve) sampai
      // kuncinya dibuka — kalau dipaksa, server menolak dan banner penolakan muncul.
    const expired = (db.penarikanToko||[]).filter(pk =>
      pk.status === "menunggu" && pk.autoApproveAt && pk.autoApproveAt <= now
      && !isPeriodeTerkunci(db.tutupBuku || [], pk.tanggal)
    );
    if (expired.length === 0) return;
    expired.forEach(pk => terapkanPenarikanToko(pk, "Otomatis (24 jam)"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.penarikanToko, db.tutupBuku, isManajer]);
  const [deleteTarget, setDeleteTarget] = useState(null); // Fix: konfirmasi hapus
  const [selectedIds, setSelectedIds] = useState([]);
  // ✅ ALUR PERSETUJUAN HAPUS KONTROL LAMA: Sales hanya boleh menghapus langsung
  // catatan kontrol yang BARU SAJA dia buat sendiri (<24 jam, dicek dari field
  // createdAt). Kalau lebih lama dari itu (mis. sales baru sadar salah input
  // 3 hari lalu), penghapusan WAJIB lewat pengajuan yang ditinjau Admin/Manajer
  // — supaya tidak ada data historis (yang sudah dipakai Rekap/Bagi Hasil)
  // hilang diam-diam tanpa jejak/persetujuan. Rules Firebase (kontrol/$tahun/$id)
  // menegakkan batas 24 jam yang sama di sisi server, ini cuma UX di sisi klien.
  const KONTROL_DELETE_WINDOW_MS = 24 * 60 * 60 * 1000;
  const [hapusKontrolPanelOpen, setHapusKontrolPanelOpen] = useState(false);
  function kontrolBisaLangsungHapus(record) {
    if (!isSalesRestricted) return true; // Admin/Manajer selalu boleh hapus langsung, kapan pun
    if (!record || !record.createdAt) return false; // entri lama (migrasi/tanpa createdAt) → wajib pengajuan
    // ✅ FIX (audit keamanan): Rules v14 hanya mengizinkan Sales menghapus langsung entri yang
    // (1) masih berstatus "menunggu", dan (2) dibuat oleh akunnya sendiri (createdBy).
    // Entri yang sudah disetujui/ditolak, milik Sales lain, atau lama tanpa createdBy → wajib pengajuan.
    if (record.status !== "menunggu") return false;
    if (!createdBy || record.createdBy !== createdBy) return false;
    return (Date.now() - record.createdAt) <= KONTROL_DELETE_WINDOW_MS;
  }
  // ✅ PERINGATAN HAPUS KONTROL TERAKHIR: bila setelah penghapusan sebuah toko tidak
  // punya kontrol aktif lagi, recalcTokoStok(..., forceIfEmpty=true) menghitung ulang
  // Stok Master Toko dari nol (hanya ditambah Penyesuaian yang sudah disetujui).
  // Stok awal yang diketik manual saat membuat toko TIDAK tersimpan di tempat lain,
  // jadi angkanya hilang. Fungsi ini mengembalikan teks peringatan, atau "" kalau aman.
  function peringatanHapusKontrolTerakhir(idsDihapus) {
    const ids = Array.isArray(idsDihapus) ? idsDihapus : [idsDihapus];
    const semua = db.kontrol || [];
    const aktif = k => k.status !== "menunggu" && k.status !== "ditolak";
    const tokoIds = [...new Set(ids.map(id => semua.find(k => k.id === id)).filter(Boolean).map(k => k.tokoId))];
    const baris = [];
    tokoIds.forEach(tid => {
      const masihAda = semua.some(k => k.tokoId === tid && aktif(k) && !ids.includes(k.id));
      if (masihAda) return;
      const toko = (db.toko || []).find(t => t.id === tid);
      if (!toko) return;
      const stok = (produkAktif || [])
        .map(p => ({ nama: p.nama || p.id, n: Number(toko[`stok_${p.id}`] || 0) }))
        .filter(x => x.n > 0);
      if (stok.length === 0) return;
      baris.push(`• ${toko.nama || tid} (stok sekarang: ${stok.map(x => `${x.nama} ${x.n}`).join(", ")})`);
    });
    if (baris.length === 0) return "";
    return "⚠️ Ini kontrol TERAKHIR untuk toko berikut. Stok Master Toko akan dihitung ulang dari nol dan bisa menjadi 0 (stok awal yang diketik manual tidak tersimpan di tempat lain):\n"
      + baris.join("\n") + "\n\nLanjutkan hapus?";
  }
  function requestHapusKontrol(id) {
    const alasan = prompt("Catatan kontrol ini sudah disetujui, sudah lebih dari 24 jam, atau bukan kamu yang membuatnya, jadi penghapusannya perlu disetujui Admin/Manajer dulu.\n\nTulis alasan pengajuan hapus (wajib):");
    if (alasan === null) return; // dibatalkan
    if (!String(alasan).trim()) { alert("Alasan wajib diisi supaya Admin/Manajer tahu kenapa entri ini mau dihapus."); return; }
    updateRecord("kontrol", id, { hapusStatus: "menunggu", hapusDiajukanOleh: alasan.trim(), hapusDiajukanAt: Date.now() });
    alert("Pengajuan hapus terkirim. Menunggu persetujuan Admin/Manajer — entri masih tampil sampai disetujui.");
  }
  function handleHapusKontrolClick(id) {
    const rec = (db.kontrol||[]).find(k=>k.id===id);
    if (kontrolBisaLangsungHapus(rec)) setDeleteTarget(id);
    else requestHapusKontrol(id);
  }
  function setujuiHapusKontrol(id) {
    const recTerdampak = (db.kontrol||[]).find(k=>k.id===id);
    if (recTerdampak && cekTutupBuku(recTerdampak.tanggal)) return;
    { const w = peringatanHapusKontrolTerakhir(id); if (w && !confirm(w)) return; }
    const tokoIdTerdampak = recTerdampak?.tokoId;
    if (recTerdampak) kembalikanTagihanLama(recTerdampak);
    voidJurnalSumber("kontrol", id, "Pengajuan hapus kontrol disetujui");
    deleteRecord("kontrol", id);
    if (tokoIdTerdampak) {
      const remaining = (db.kontrol||[]).filter(k => k.id !== id);
      // forceIfEmpty=true: kalau ini kontrol terakhir toko ini, reset stok
      // ke 0 alih-alih membiarkan angka basi dari kontrol yang baru dihapus.
      recalcTokoStok(tokoIdTerdampak, remaining, undefined, true);
    }
  }
  function tolakHapusKontrol(id) {
    if (!confirm("Tolak pengajuan hapus catatan kontrol ini? Entri akan tetap ada.")) return;
    updateRecord("kontrol", id, { hapusStatus: null, hapusDiajukanOleh: null, hapusDiajukanAt: null });
  }

  // ✅ WORKFLOW PERSETUJUAN "Tambah Kontrol" (Stok Awal) dari Sales — dipakai
  // baik dari banner ringkasan (panel "Tinjau Pengajuan") maupun dari baris
  // riwayat kontrol per-toko, supaya logikanya satu tempat (tidak diduplikasi).
  const [kontrolPanelOpen, setKontrolPanelOpen] = useState(false);
  // ─── PIUTANG OTOMATIS DARI SETORAN SEBAGIAN ───
  // Kalau nominal yang disetor toko < estimasi revenue kunjungan ini,
  // otomatis catat selisihnya sebagai Piutang di modul Neraca Keuangan
  // (kategori "Piutang Toko/Konsinyasi") — supaya bisa dilacak & dilunasi
  // lewat sana, bukan cuma nyangkut sebagai catatan teks di kontrolnya.
  // ⚠️ HANYA dipanggil dari titik yang PASTI dieksekusi Admin/Manajer
  // (submit Admin/Manajer langsung, atau saat Admin/Manajer menyetujui
  // pengajuan Sales) — rules Firebase untuk "hutangPiutang" memang cuma
  // mengizinkan Admin/Manajer menulis sama sekali, tidak ada jalur Sales.
  // Kalau dipanggil dari device Sales (mis. lewat auto-approve 24 jam yang
  // bisa terpicu dari device mana pun), tulisannya akan DITOLAK rules —
  // makanya sengaja TIDAK dipanggil dari alur auto-approve; piutangnya
  // baru tercatat begitu ada Admin/Manajer yang membuka & menyetujui entri
  // itu secara eksplisit (nominal/keterangan setoran tetap tersimpan utuh
  // di kontrolnya sendiri sambil menunggu).
  function syncPiutangSetoran(rec) {
    const estimasi = produkAktif.reduce((s,p)=>s+(Number(rec[`terjual_${p.id}`])||0)*(p.harga||0),0);
    const nominalIsi = rec.nominalDisetor==="" || rec.nominalDisetor==null ? null : Number(rec.nominalDisetor)||0;
    const selisih = nominalIsi==null ? 0 : Math.max(0, estimasi - nominalIsi);
    const existingPiutang = rec.piutangId ? (db.hutangPiutang||[]).find(h=>h.id===rec.piutangId) : null;
    if (selisih <= 0) {
      // Tidak ada (lagi) piutang dari setoran kunjungan ini. Kalau
      // sebelumnya sempat tercatat piutang (mis. nominal diedit ulang jadi
      // pas) dan belum ada cicilan sama sekali, hapus supaya tidak nyangkut
      // piutang "hantu" Rp0 / sudah tidak relevan lagi.
      if (existingPiutang && !Number(existingPiutang.terbayar||0)) {
        deleteRecord("hutangPiutang", existingPiutang.id);
        updateRecord("kontrol", rec.id, { piutangId: null });
      }
      return;
    }
    const tokoNama = (db.toko||[]).find(t=>t.id===rec.tokoId)?.nama || "Toko";
    const keterangan = `Otomatis dari kunjungan kontrol ${rec.tanggal} (${tokoNama}): estimasi ${fmtRp(estimasi)}, disetor ${fmtRp(nominalIsi)}.`
      + (rec.keteranganSetoran ? ` Catatan sales: ${rec.keteranganSetoran}` : "");
    if (existingPiutang) {
      // Update piutang yang SUDAH ADA (bukan bikin baru) — supaya kontrol
      // yang diedit ulang tidak menghasilkan piutang dobel untuk kunjungan
      // yang sama. Nominal cicilan (terbayar) yang mungkin sudah dilunasi
      // sebagian lewat modul Piutang TIDAK disentuh di sini.
      updateRecord("hutangPiutang", existingPiutang.id, {
        nominalAwal: selisih, keterangan, tanggal: rec.tanggal, bulanKey: bulanKeyOf(rec.tanggal),
      });
    } else {
      // Tindak lanjut bisa jalan di dua HP Admin sekaligus: ID tetap per kontrol mencegah piutang dobel.
      const newId = rec.disetujuiOleh === "Otomatis (tanpa persetujuan)" ? `HP-${rec.id}` : genUniqueId("HP");
      addRecord("hutangPiutang", {
        id: newId, tipe: "piutang", pihak: tokoNama, kategori: "Piutang Toko/Konsinyasi",
        nominalAwal: selisih, terbayar: 0, tanggal: rec.tanggal, bulanKey: bulanKeyOf(rec.tanggal),
        jatuhTempo: "", keterangan, sumberKontrolId: rec.id,
      });
      updateRecord("kontrol", rec.id, { piutangId: newId });
    }
  }

  // ── PRODUK RUSAK DIBAYAR ──────────────────────────────────────────────
  // Hanya dijalankan dari titik yang sama dengan syncPiutangSetoran (Admin/Manajer; rules
  // hutangPiutang menolak Sales). Piutang dibuat/diubah/dihapus mengikuti `rusakTanggungan`
  // dan jumlah rusak TERBARU di entri; jurnalnya ikut jurnal Kontrol (syncJurnalKontrol).
  function syncPiutangRusak(rec) {
    const existing = rec.rusakPiutangId ? (db.hutangPiutang||[]).find(h=>h.id===rec.rusakPiutangId) : null;
    if (!existing && tanggunganRusak(rec) === "tidak") return;
    const namaToko = (db.toko||[]).find(t=>t.id===rec.tokoId)?.nama || "Toko";
    const r = rencanaPiutangRusak(rec, produkAktif, { piutang: existing, namaToko, idBaru: `HPR-${rec.id}` });
    if (r.aksi === "buat") {
      addRecord("hutangPiutang", { id: r.id, ...r.data, bulanKey: bulanKeyOf(rec.tanggal) });
      updateRecord("kontrol", rec.id, { rusakPiutangId: r.id });
    } else if (r.aksi === "ubah") {
      updateRecord("hutangPiutang", r.id, { ...r.data, bulanKey: bulanKeyOf(rec.tanggal) });
      if (r.pihakTerkunci) alert("Piutang produk rusak ini sudah mulai dicicil, jadi pihak penanggungnya tidak ikut berubah. Nominalnya sudah disesuaikan.");
    } else if (r.aksi === "hapus") {
      deleteRecord("hutangPiutang", r.id);
      updateRecord("kontrol", rec.id, { rusakPiutangId: null });
    }
  }

  // ── TAGIHAN LAMA DITERIMA ─────────────────────────────────────────────
  // Uang yang diterima Sales di kunjungan ini untuk melunasi piutang toko dari
  // kunjungan sebelumnya. Otomatis mengurangi saldo piutang (field `terbayar`) di
  // Hutang/Piutang, paling lama dulu, dan dibalik persis kalau kontrolnya
  // diedit/dihapus/ditolak (alokasinya disimpan di record: alokasiTagihanLama).
  // TIDAK membuat Kas Masuk/jurnal (akuntansi belum dipakai; uang Sales sering
  // ditumpuk sampai akhir perjalanan). Hanya dipanggil dari jalur Admin/Manajer
  // (sama seperti syncPiutangSetoran: Rules hutangPiutang hanya untuk mereka).
  const ctxTagihan = () => ({ hutangPiutang: db.hutangPiutang, toko: db.toko, kontrol: db.kontrol });
  function terapkanDeltaPiutang(delta) {
    perubahanTerbayar(db.hutangPiutang, delta).forEach(p =>
      updateRecord("hutangPiutang", p.id, { terbayar: p.terbayar }));
  }
  function sinkronTagihanLama(rec) {
    const { delta, alokasiBaru, tidakTeralokasi } = hitungDeltaTagihanLama(ctxTagihan(), rec);
    terapkanDeltaPiutang(delta);
    if (JSON.stringify(rec.alokasiTagihanLama || []) !== JSON.stringify(alokasiBaru)) {
      updateRecord("kontrol", rec.id, { alokasiTagihanLama: alokasiBaru });
    }
    return tidakTeralokasi;
  }
  function kembalikanTagihanLama(rec) {
    terapkanDeltaPiutang(hitungDeltaTagihanLama(ctxTagihan(), rec, { hapus: true }).delta);
  }

  // ── Lepas token foto kontrol (Admin/Manajer) ──
  // Hanya mengosongkan field foto_* di RTDB (per-field, tidak menimpa field lain). File di Cloudinary
  // tidak tersentuh — hapus manual di Cloudinary bila ingin membebaskan storage. Bulan yang sudah
  // Tutup Buku dilewati karena rules menolak tulisan ke periode terkunci.
  function lepasFotoKontrol(rec, fields) {
    if (isSalesRestricted) return;
    if (isPeriodeTerkunci(db.tutupBuku || [], rec.tanggal)) {
      alert("Periode kontrol ini sudah Tutup Buku, foto tidak bisa dilepas. Buka kunci periode dulu.");
      return;
    }
    const upd = {};
    fields.forEach(f => { if (rec[f]) upd[f] = null; });
    if (Object.keys(upd).length) updateRecord("kontrol", rec.id, upd);
  }
  const ringkasanFotoPerBulan = useMemo(() => {
    const m = {};
    (db.kontrol || []).forEach(k => {
      const n = SLOT_KEYS.filter(sl => k[fieldFoto(sl)]).length;
      if (!n || !k.tanggal) return;
      const b = String(k.tanggal).slice(0, 7);
      (m[b] = m[b] || { kontrol: 0, foto: 0, terkunci: isPeriodeTerkunci(db.tutupBuku || [], k.tanggal) });
      m[b].kontrol += 1; m[b].foto += n;
    });
    return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0]));
  }, [db.kontrol, db.tutupBuku]);
  function lepasFotoBulan() {
    const info = ringkasanFotoPerBulan.find(([b]) => b === bersihFotoBulan)?.[1];
    if (!info) return;
    if (info.terkunci) return alert("Bulan ini sudah Tutup Buku, foto tidak bisa dilepas.");
    if (!window.confirm(`Lepas ${info.foto} foto dari ${info.kontrol} kontrol bulan ${bersihFotoBulan}?\n\nHanya menghapus tampilannya di aplikasi. File di Cloudinary tidak ikut terhapus.`)) return;
    (db.kontrol || []).filter(k => String(k.tanggal || "").startsWith(bersihFotoBulan)).forEach(k => {
      const upd = {};
      SLOT_KEYS.forEach(sl => { if (k[fieldFoto(sl)]) upd[fieldFoto(sl)] = null; });
      if (Object.keys(upd).length) updateRecord("kontrol", k.id, upd);
    });
    setBersihFotoBulan(""); setBersihFotoModal(false);
  }

  function setujuiKontrolPengajuan(id) {
    const rec = (db.kontrol||[]).find(k=>k.id===id);
    if (!rec) return;
    if (cekTutupBuku(rec.tanggal)) return;
    // ✅ FIX BUG: sebelumnya dipanggil lewat setTimeout(...,300) dengan asumsi
    // data lokal `db` sudah ter-update setelah jeda itu — TAPI closure fungsi
    // ini (recalcTokoStok, syncProdukIdsDariStokKontrol) terikat ke snapshot
    // `db` dari render SEBELUM tombol diklik, jadi berapa pun lama ditunggu,
    // tetap membaca status lama ("menunggu") dan recalcTokoStok mengabaikan
    // entri ini (dianggap belum final) — stok Master Toko tidak pernah
    // ter-update walau ceklis produk sudah benar (itu tidak bergantung status).
    // Sekarang dibangun list yang SUDAH mencerminkan status baru secara
    // eksplisit & sinkron, sama seperti pola "extraKontrolList" yang sudah
    // benar dipakai di submit() Tambah/Edit Kontrol — tidak perlu menunggu
    // React re-render sama sekali.
    const updatedRec = { ...rec, status: "disetujui", disetujuiOleh: "Manual" };
    updateRecord("kontrol", id, { status: "disetujui", disetujuiOleh: "Manual" });
    const updatedList = (db.kontrol||[]).map(k => k.id===id ? updatedRec : k);
    recalcTokoStok(rec.tokoId, updatedList);
    syncProdukIdsDariStokKontrol(rec.tokoId, updatedRec);
    syncJurnalKontrol(updatedRec);
    syncPiutangSetoran(updatedRec);
    syncPiutangRusak(updatedRec);
    sinkronTagihanLama(updatedRec);
  }
  function tolakKontrolPengajuan(id) {
    if (!confirm("Tolak pengajuan Kontrol Bulanan (Stok Awal) ini? Entri akan tetap tersimpan (ditandai Ditolak) tapi tidak memengaruhi stok Master Toko.")) return;
    const rec = (db.kontrol||[]).find(k=>k.id===id);
    updateRecord("kontrol", id, { status: "ditolak", disetujuiOleh: "Manual" });
    if (rec) {
      const updatedList = (db.kontrol||[]).map(k => k.id===id ? { ...k, status:"ditolak", disetujuiOleh:"Manual" } : k);
      recalcTokoStok(rec.tokoId, updatedList);
      voidJurnalSumber("kontrol", id, "Pengajuan kontrol ditolak");
      sinkronTagihanLama({ ...rec, status: "ditolak" });
    }
  }

  // ✅ WORKFLOW PERSETUJUAN "Tarik/Non-Aktifkan Toko" dari Sales — dulu
  // ditolak mentah-mentah (lihat komentar lama di openTokoStatusModal),
  // sekarang disamakan dengan Penyesuaian Stok & Tambah Kontrol: Sales boleh
  // MENGAJUKAN, Admin/Manajer yang menyetujui/menolak. Disimpan di koleksi
  // baru "penarikanToko" (bukan langsung menulis ke "toko") supaya toko tetap
  // Aktif & tidak berubah apa pun sampai disetujui.
  const [penarikanTokoPanelOpen, setPenarikanTokoPanelOpen] = useState(false);
  // Menerapkan efek nyata penarikan toko ke Master Toko — dipanggil saat
  // disetujui manual oleh Admin/Manajer ATAU otomatis lewat 24 jam.
  function terapkanPenarikanToko(pk, disetujuiOleh, sudahTercatat) {
    const toko = (db.toko||[]).find(t=>t.id===pk.tokoId);
    // Pengajuan langsung sudah dibuat berstatus "disetujui" (Sales tidak boleh mengubahnya lagi).
    if (!sudahTercatat) updateRecord("penarikanToko", pk.id, { status: "disetujui", disetujuiOleh });
    if (!toko) return;
    const tokoUpdates = { status: "Non-Aktif", produkIds: [], ...buildProdukFlagUpdates([]),
      statusHistory: appendStatusHistory(toko.statusHistory, "Non-Aktif", pk.tanggal,
        `Pengajuan penarikan dari lapangan disetujui (${disetujuiOleh}) — toko "${toko.nama}"`) };
    const naik = {}, turun = {};
    let adaNaik = false, adaTurun = false;
    produkAktif.forEach(p => {
      const sebelum = Number(toko[`stok_${p.id}`]||0);
      const sesudah = Number(pk[`stokAkhir_${p.id}`]||0);
      const delta = sesudah - sebelum;
      tokoUpdates[`stok_${p.id}`] = sesudah;
      if (delta > 0) { naik[`jumlah_${p.id}`] = delta; adaNaik = true; }
      else if (delta < 0) { turun[`jumlah_${p.id}`] = -delta; adaTurun = true; }
    });
    updateRecord("toko", toko.id, tokoUpdates);
    const catatanOtomatis = `Otomatis tercatat dari penarikan stok saat toko "${toko.nama}" dinonaktifkan (pengajuan disetujui — ${disetujuiOleh}).`;
    if (adaTurun) addRecord("penyesuaian", { id: genUniqueId("PZ"), tokoId: toko.id, tanggal: pk.tanggal, jenis: "Tarik", catatan: catatanOtomatis, dicatatOleh: `Sistem (${disetujuiOleh})`, ...turun, status:"disetujui" });
    if (adaNaik) addRecord("penyesuaian", { id: genUniqueId("PZ"), tokoId: toko.id, tanggal: pk.tanggal, jenis: "Tambah", catatan: catatanOtomatis, dicatatOleh: `Sistem (${disetujuiOleh})`, ...naik, status:"disetujui" });
  }
  function setujuiPenarikanToko(id) {
    const pk = (db.penarikanToko||[]).find(p=>p.id===id);
    if (!pk) return;
    terapkanPenarikanToko(pk, "Manual");
  }
  function tolakPenarikanToko(id) {
    if (!confirm("Tolak pengajuan tarik/non-aktifkan toko ini? Toko akan tetap Aktif.")) return;
    updateRecord("penarikanToko", id, { status: "ditolak", disetujuiOleh: "Manual" });
  }

  // ✅ WORKFLOW PERSETUJUAN "Penyesuaian Stok" — diekstrak dari JSX inline
  // (dulu duplikat logic Setujui/Tolak per baris di riwayat toko) supaya bisa
  // dipakai juga oleh panel ringkasan "Tinjau Pengajuan" (banner atas).
  const [penyesuaianPanelOpen, setPenyesuaianPanelOpen] = useState(false);
  function setujuiPenyesuaian(pz) {
    updateRecord("penyesuaian", pz.id, { status:"disetujui", disetujuiOleh:"Manual" });
    // ✅ FIX BUG sama seperti setujuiKontrolPengajuan: list eksplisit,
    // bukan setTimeout+db basi (lihat komentar lengkap di sana).
    const updatedList = (db.penyesuaian||[]).map(p => p.id===pz.id ? { ...p, status:"disetujui", disetujuiOleh:"Manual" } : p);
    recalcTokoStok(pz.tokoId, undefined, updatedList);
  }
  function tolakPenyesuaian(pz) {
    if (!confirm("Tolak pengajuan penyesuaian stok ini?")) return;
    updateRecord("penyesuaian", pz.id, { status:"ditolak", disetujuiOleh:"Manual" });
    // ✅ FIX SINKRONISASI: submitPenyesuaian (jenis "Tambah"/"Tarik") langsung
    // mendaftarkan/menghapus ceklis "Produk yang Dijual" SEKETIKA saat
    // diajukan — kalau ditolak, kembalikan lagi ceklisnya kecuali ada alasan
    // lain (riwayat Kontrol / pengajuan lain yang belum/tidak ditolak).
    const tokoTerdampak = (db.toko||[]).find(t=>t.id===pz.tokoId);
    if (tokoTerdampak && pz.jenis === "Tambah") {
      const produkDiPengajuanIni = produkAktif.filter(p => Number(pz[`jumlah_${p.id}`]||0) > 0);
      const adaAlasanLain = (p) => {
        const adaKontrol = (db.kontrol||[]).some(k => k.tokoId===tokoTerdampak.id && k.status!=="menunggu" && k.status!=="ditolak" &&
          (Number(k[`stok_${p.id}`]||0)>0 || Number(k[`terjual_${p.id}`]||0)>0));
        const adaPenyesuaianLain = (db.penyesuaian||[]).some(pz2 => pz2.id!==pz.id &&
          pz2.tokoId===tokoTerdampak.id && pz2.status!=="ditolak" && Number(pz2[`jumlah_${p.id}`]||0)>0);
        return adaKontrol || adaPenyesuaianLain;
      };
      const toRemove = produkDiPengajuanIni.filter(p=>!adaAlasanLain(p)).map(p=>p.id);
      if (toRemove.length > 0) {
        const existingIds = produkAktif.filter(p=>!!tokoTerdampak[`produk_${p.id}`]).map(p=>p.id);
        const finalIds = existingIds.filter(id=>!toRemove.includes(id));
        updateRecord("toko", tokoTerdampak.id, { produkIds: finalIds, ...buildProdukFlagUpdates(finalIds) });
      }
    } else if (tokoTerdampak && pz.jenis === "Tarik") {
      const produkDiPengajuanIni = produkAktif.filter(p => Number(pz[`jumlah_${p.id}`]||0) > 0);
      const masihAdaAlasanTarikLain = (p) => (db.penyesuaian||[]).some(pz2 => pz2.id!==pz.id &&
        pz2.tokoId===tokoTerdampak.id && pz2.jenis==="Tarik" && pz2.status!=="ditolak" && Number(pz2[`jumlah_${p.id}`]||0)>0);
      const toRestore = produkDiPengajuanIni.filter(p=>!masihAdaAlasanTarikLain(p)).map(p=>p.id);
      if (toRestore.length > 0) {
        const existingIds = produkAktif.filter(p=>!!tokoTerdampak[`produk_${p.id}`]).map(p=>p.id);
        const finalIds = [...new Set(existingIds.concat(toRestore))];
        updateRecord("toko", tokoTerdampak.id, { produkIds: finalIds, ...buildProdukFlagUpdates(finalIds) });
      }
    }
  }

  function toggleSelect(id) {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id]);
  }
  function toggleSelectAll(rows, allChecked) {
    if (allChecked) setSelectedIds(prev => prev.filter(id => !rows.find(r=>r.id===id)));
    else setSelectedIds(prev => [...new Set([...prev, ...rows.map(r=>r.id)])]);
  }
  function deleteSelected() {
    // ✅ Pisahkan mana yang boleh langsung dihapus (Admin/Manajer, atau entri
    // Sales sendiri yang masih <24 jam) dari yang harus lewat pengajuan
    // persetujuan (entri Sales yang sudah lama) — lihat kontrolBisaLangsungHapus.
    const records = selectedIds.map(id => (db.kontrol||[]).find(k=>k.id===id)).filter(Boolean);
    const langsung = records.filter(kontrolBisaLangsungHapus).map(r=>r.id);
    const perluAjukan = records.filter(r=>!kontrolBisaLangsungHapus(r));

    if (langsung.length === 0 && perluAjukan.length === 0) { setSelectedIds([]); return; }

    if (langsung.length > 0) {
      const langsungTerkunci = langsung.filter(id => isPeriodeTerkunci(db.tutupBuku || [], (db.kontrol||[]).find(k=>k.id===id)?.tanggal));
      const langsungBisaHapus = langsung.filter(id => !langsungTerkunci.includes(id));
      if (langsungTerkunci.length > 0) {
        alert(`${langsungTerkunci.length} catatan dilewati karena bulan periodenya sudah ditutup buku (terkunci). Buka kunci dulu di Laporan Neraca → Tutup Buku kalau memang perlu dihapus.`);
      }
      if (langsungBisaHapus.length === 0 && perluAjukan.length === 0) { setSelectedIds([]); return; }
      if (langsungBisaHapus.length > 0 && !confirm(`Hapus ${langsungBisaHapus.length} catatan kontrol terpilih? Tindakan ini permanen.` + (() => { const w = peringatanHapusKontrolTerakhir(langsungBisaHapus); return w ? "\n\n" + w.replace(/\n\nLanjutkan hapus\?$/, "") : ""; })())) {
        if (perluAjukan.length === 0) return;
      } else if (langsungBisaHapus.length > 0) {
        const affectedTokoIds = [...new Set(langsungBisaHapus.map(id => (db.kontrol||[]).find(k=>k.id===id)?.tokoId).filter(Boolean))];
        // Kembalikan alokasi Tagihan Lama dulu — digabung per piutang supaya beberapa
        // kontrol yang menyentuh piutang yang sama tidak saling menimpa.
        const deltaBulk = {};
        langsungBisaHapus.forEach(id => {
          const r = (db.kontrol||[]).find(k=>k.id===id);
          if (!r) return;
          Object.entries(hitungDeltaTagihanLama(ctxTagihan(), r, { hapus: true }).delta)
            .forEach(([pid, d]) => { deltaBulk[pid] = (deltaBulk[pid]||0) + d; });
        });
        terapkanDeltaPiutang(deltaBulk);
        langsungBisaHapus.forEach(id => { voidJurnalSumber("kontrol", id, "Kontrol dihapus (bulk)"); deleteRecord("kontrol", id); });
        const remaining = (db.kontrol||[]).filter(k => !langsungBisaHapus.includes(k.id));
        affectedTokoIds.forEach(tokoId => recalcTokoStok(tokoId, remaining, undefined, true));
      }
    }
    if (perluAjukan.length > 0) {
      const alasan = prompt(`${perluAjukan.length} catatan kontrol terpilih sudah lebih dari 24 jam, jadi harus diajukan dulu ke Admin/Manajer.\n\nTulis alasan pengajuan hapus untuk semuanya (wajib):`);
      if (alasan !== null && String(alasan).trim()) {
        perluAjukan.forEach(r => updateRecord("kontrol", r.id, { hapusStatus:"menunggu", hapusDiajukanOleh: alasan.trim(), hapusDiajukanAt: Date.now() }));
        alert(`${perluAjukan.length} pengajuan hapus terkirim, menunggu persetujuan Admin/Manajer.`);
      }
    }
    setSelectedIds([]);
  }
  // Modal untuk mengubah status toko langsung dari kontrol (tarik/non-aktifkan toko)
  const [tokoStatusModal, setTokoStatusModal] = useState(null); // { toko, mode:"nonaktif"|"aktif" }
  const [stokPenarikan, setStokPenarikan] = useState({}); // stok saat penarikan { produkId: jumlah }
  // ✅ Tanggal PASTI toko ditarik/dinonaktifkan (default hari ini, tapi bisa
  // digeser mundur kalau pencatatannya baru dilakukan belakangan) — dipakai
  // untuk riwayat status toko, supaya Rekap Siklus Wilayah bisa tahu persis
  // toko ini ditarik pada tanggal berapa (bukan cuma "hari ini disimpan").
  const [tanggalPenarikan, setTanggalPenarikan] = useState(() => tglLokal());
  // ✅ BARU: Modal Edit Status Toko — ubah Aktif/Baru/Non-Aktif langsung dari TabKontrol
  const [editStatusModal, setEditStatusModal] = useState(null); // { toko } | null
  const [editStatusValue, setEditStatusValue] = useState(""); // "Aktif" | "Baru" | "Non-Aktif"
  const [editStatusCatatan, setEditStatusCatatan] = useState("");
  // ✅ Tanggal PASTI perubahan status (default hari ini, bisa digeser mundur
  // kalau perubahannya baru dicatat belakangan) — dipakai untuk riwayat
  // status toko, supaya Rekap Siklus Wilayah bisa merekonstruksi status
  // toko secara akurat pada tanggal berapa pun di masa lalu.
  const [editStatusTanggal, setEditStatusTanggal] = useState(() => tglLokal());
  // ✅ Modal Tambah Toko Cepat dari Kontrol
  const [tambahTokoModal, setTambahTokoModal] = useState(false);
  const [tambahTokoForm, setTambahTokoForm] = useState({ nama:"", ruteId:"", status:"Aktif", catatan:"" });
  const ttf = (k,v) => setTambahTokoForm(p=>({...p,[k]:v}));
  const f = (k,v) => setForm(p=>({...p,[k]:v}));
  // Pemberitahuan kalau status kunjungan diubah otomatis (Tutup/Tidak Terjual → Terjual) karena ada penjualan.
  const [infoStatusOtomatis, setInfoStatusOtomatis] = useState("");
  // ✅ Penyesuaian Stok lapangan (di luar siklus kontrol rutin): Tambah / Kurang / Tarik Sebagian
  const [penyesuaianModal, setPenyesuaianModal] = useState(false);
  const [penyesuaianForm, setPenyesuaianForm] = useState(null); // null saat tertutup
  const pf = (k,v) => setPenyesuaianForm(p=>({...p,[k]:v}));
  // ✅ Penjualan Luar Rute: sales menjual produk di luar kunjungan rute normal
  // (mis. rute lain saat kontrol rute 1, atau penjualan perorangan) dan TIDAK
  // tahu/lupa nama toko & rutenya. Dicatat terpisah dari Kontrol Bulanan
  // (yang selalu mewajibkan toko & rute) supaya penjualan tetap tercatat &
  // masuk laporan, tanpa memaksa sales mengarang nama toko/rute.
  const [luarRuteForm, setLuarRuteForm] = useState(null); // null saat tertutup
  const lf = (k,v) => setLuarRuteForm(p=>({...p,[k]:v}));

  const produkAktif = useMemo(() => sortProdukByUrutan((db.produk||[]).filter(p=>p.aktif!==false)), [db.produk]);

  // ═══════════════════════════════════════════════════════════════════
  //  FASE 3 DOUBLE-ENTRY ACCOUNTING — posting Kontrol & Penjualan Luar Rute
  //  (lihat akuntansiHelpers.js & RANCANGAN-double-entry.md §6 Fase 3).
  //  SEMUA fungsi di bawah ini sengaja "aman gagal" (try/catch sendiri,
  //  terpisah dari penyimpanan record kontrol/penjualanLuar-nya) — supaya
  //  fitur pencatatan kunjungan/penjualan yang sudah lama dipakai TIDAK
  //  PERNAH terhambat oleh fitur akuntansi baru yang masih tahap awal.
  // ═══════════════════════════════════════════════════════════════════

  // Cari entry jurnal AKTIF (belum void) untuk 1 sumber tertentu.
  // ✅ FIX (akar masalah siklus tak berhenti — lihat catatan lengkap di
  // buatEntryPembalik(), akuntansiHelpers.js, dan jurnalAktifSumber() di
  // NeracaKeuangan.jsx): kecualikan entry PEMBALIK supaya tidak ikut
  // dibalik ulang secara berantai.
  function jurnalAktifUntukSumber(sumberTipe, sumberId) {
    return (db.jurnalUmum || []).filter(j => j.sumberTipe === sumberTipe && j.sumberId === sumberId && !j.void && !j.isPembalik);
  }
  // Batalkan semua jurnal aktif untuk 1 sumber (dipakai sebelum re-post saat
  // edit/approve ulang, dan saat record sumbernya dihapus/ditolak).
  function voidJurnalSumber(sumberTipe, sumberId, alasan) {
    if (!voidJurnal) return;
    jurnalAktifUntukSumber(sumberTipe, sumberId).forEach(j => voidJurnal(j.id, { alasan, createdBy }));
  }

  // ✅ FIX BUG (audit Fase 8): cekKunci() sudah dipasang di Kas/Stock
  // Opname/Hutang-Piutang sejak awal, tapi TIDAK PERNAH ada di Kontrol
  // maupun Penjualan Luar Rute — jadi transaksi bertanggal di bulan yang
  // sudah ditutup buku (snapshot saldoAkunBulanan, Fase 7) tetap bisa
  // diposting/diedit/dihapus, dan karena hitungSaldoAkunTerkini() (Fase 8)
  // cuma menjumlah jurnal SETELAH bulan tertutup terakhir, entry begini
  // jadi permanen tidak ikut terhitung — saldo di "Neraca versi Jurnal"
  // diam-diam meleset tanpa peringatan apa pun. Pola sama persis dengan
  // cekKunci() di NeracaKeuangan.jsx.
  function cekTutupBuku(dateStr) {
    if (isPeriodeTerkunci(db.tutupBuku || [], dateStr)) {
      alert(`Periode ${bulanKeyOf(dateStr)} sudah ditutup buku (terkunci) di Laporan Neraca. Buka kunci dulu di sub-bagian "Tutup Buku" kalau memang perlu diubah.`);
      return true;
    }
    return false;
  }

  // Sinkronkan jurnal untuk 1 record KONTROL sesuai status-nya SEKARANG:
  //  - "disetujui" → void jurnal lama (kalau ada, utk kasus edit/approve
  //    ulang) lalu posting jurnal baru dari data terkini.
  //  - selain itu ("menunggu"/"ditolak") → pastikan TIDAK ADA jurnal aktif
  //    (void kalau ternyata masih ada, mis. status berubah dari disetujui).
  // Dipanggil dengan record FINAL (sudah termasuk field yang baru diubah),
  // BUKAN state React `db.kontrol` yang closure-nya bisa basi.
  function syncJurnalKontrol(record) {
    if (!postJurnal) return; // prop belum ada (kompatibilitas versi lama)
    if (record.status !== "disetujui") {
      voidJurnalSumber("kontrol", record.id, "Kontrol tidak/belum disetujui");
      return;
    }
    // Jaring pengaman terakhir (bukan pengecekan interaktif) — dipanggil
    // juga dari jalur non-interaktif seperti auto-approve 24 jam yang bisa
    // berjalan di sesi siapa pun yang sedang online. Silent skip + warn,
    // TANPA alert, supaya tidak memunculkan popup di sesi orang lain.
    if (isPeriodeTerkunci(db.tutupBuku || [], record.tanggal)) {
      console.warn(`syncJurnalKontrol: periode ${bulanKeyOf(record.tanggal)} sudah tertutup buku, jurnal Kontrol ${record.id} dilewati.`);
      return;
    }
    voidJurnalSumber("kontrol", record.id, "Kontrol diposting ulang (edit/approve)");
    try {
      const baris = bangunBarisJurnalKontrol(record, db.produk || []);
      if (baris) {
        postJurnal({ tanggal: record.tanggal, sumberTipe: "kontrol", sumberId: record.id,
          keterangan: `Penjualan Konsinyasi — toko ${record.tokoId}`, baris, createdBy });
      }
    } catch (e) {
      console.warn("Gagal memposting jurnal Kontrol (data kontrol tetap tersimpan):", e);
    }
  }

  // Jurnal Penjualan Luar Rute yang dicatat Sales (lihat submitLuarRute).
  useEffect(() => {
    if (embedded || !isManajer || dataStillSyncing) return;
    const rec = (db.penjualanLuar||[]).find(p => p.tindakLanjut && !isPeriodeTerkunci(db.tutupBuku || [], p.tanggal));
    if (!rec) return;
    updateRecord("penjualanLuar", rec.id, { tindakLanjut: null });
    if (!jurnalAktifUntukSumber("penjualanLuar", rec.id).length) postJurnalPenjualanLuar({ ...rec, tindakLanjut: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.penjualanLuar, db.tutupBuku, isManajer, dataStillSyncing]);

  // Entri dari Sales tanpa persetujuan sudah "disetujui", tetapi jurnal, piutang setoran, dan
  // tagihan lama hanya boleh ditulis Admin/Manajer. Satu entri per putaran supaya saldo piutang
  // dihitung dari data terbaru.
  useEffect(() => {
    if (embedded) return; // proses otomatis cukup dijalankan instance utama
    if (!isManajer || dataStillSyncing) return;
    const rec = (db.kontrol||[]).find(k => k.tindakLanjut && (!k.status || k.status === "disetujui")
      && !isPeriodeTerkunci(db.tutupBuku || [], k.tanggal));
    if (!rec) return;
    const bersih = { ...rec, tindakLanjut: null };
    updateRecord("kontrol", rec.id, { tindakLanjut: null });
    syncJurnalKontrol(bersih);
    syncPiutangSetoran(bersih);
    syncPiutangRusak(bersih);
    sinkronTagihanLama(bersih);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.kontrol, db.tutupBuku, isManajer, dataStillSyncing]);

  // Penjualan Luar Rute tidak punya alur persetujuan (langsung final saat
  // disimpan) — posting cukup sekali saat ditambahkan, void saat dihapus.
  function postJurnalPenjualanLuar(record) {
    if (!postJurnal) return;
    // Jaring pengaman terakhir — sama seperti di syncJurnalKontrol di atas.
    if (isPeriodeTerkunci(db.tutupBuku || [], record.tanggal)) {
      console.warn(`postJurnalPenjualanLuar: periode ${bulanKeyOf(record.tanggal)} sudah tertutup buku, jurnal Penjualan Luar Rute ${record.id} dilewati.`);
      return;
    }
    try {
      const baris = bangunBarisJurnalPenjualanLuar(record, db.produk || []);
      if (baris) {
        postJurnal({ tanggal: record.tanggal, sumberTipe: "penjualanLuar", sumberId: record.id,
          keterangan: `Penjualan Luar Rute — wilayah ${record.wilayahId}`, baris, createdBy });
      }
    } catch (e) {
      console.warn("Gagal memposting jurnal Penjualan Luar Rute (data tetap tersimpan):", e);
    }
  }

  // ⚡ OPTIMISASI PERFORMA (setelah laporan "input kontrol masih stuck"):
  // versi sebelumnya memakai `.find()` di dalam `.map()` untuk toko/rute/
  // wilayah tiap baris kontrol (O(kontrol × toko)) — SAMA seperti bug yang
  // sudah diperbaiki di useAnalytics.js. Di sini juga diganti ke Map lookup
  // O(1). Dependensi useMemo juga dipersempit dari `[db, produkAktif]`
  // (recompute setiap tabel APA PUN berubah — produk, pengguna, dll — bukan
  // cuma kontrol) jadi hanya tabel yang benar-benar dipakai di sini, supaya
  // tidak ada kerja ulang percuma saat admin mengedit tabel lain.
  //
  // CATATAN: sengaja TIDAK diganti pakai `analytics.kontrol` dari
  // useAnalytics walau perhitungannya mirip, karena totalRev/Bonus/Terjual
  // di sini SENGAJA cuma menghitung produk yang masih aktif (produkAktif),
  // sedangkan analytics.kontrol menghitung SEMUA produk termasuk yang sudah
  // dinonaktifkan — beda makna, jadi tidak boleh disatukan tanpa mengubah
  // perilaku tampilan Kontrol yang sudah ada.
  const tokoByIdKontrol = useMemo(() => new Map((db.toko||[]).map(t => [t.id, t])), [db.toko]);
  const ruteByIdKontrol = useMemo(() => new Map((db.rute||[]).map(r => [r.id, r])), [db.rute]);
  const wilayahByIdKontrol = useMemo(() => new Map((db.wilayah||[]).map(w => [w.id, w])), [db.wilayah]);
  const enrichedSemua = useMemo(() => (db.kontrol||[]).map(k => {
    const toko = tokoByIdKontrol.get(k.tokoId) || null;
    // Rute & wilayah baris kontrol SELALU mengikuti rute toko SAAT INI (keputusan Ach,
    // 6 Okt 2026): kalau toko dipindah rute, seluruh riwayat kunjungannya ikut pindah di
    // Tab Kontrol, Rekap, Dashboard, dan Bagi Hasil. Dari 5 Sep s/d 6 Okt 2026 sempat
    // dipakai snapshot per-entri (k.ruteId/k.wilayahId) agar riwayat tidak ikut pindah;
    // itu DIBALIK. Field ruteId/wilayahId lama di record kontrol kini DIABAIKAN saat membaca.
    // Konsekuensi: pindah rute LINTAS WILAYAH menggeser angka wilayah bulan lampau.
    const rute = toko ? (ruteByIdKontrol.get(toko.ruteId) || null) : null;
    const wilayah = rute ? (wilayahByIdKontrol.get(rute.wilayahId) || null) : null;
    let totalRev = 0, totalBonus = 0, totalTerjual = 0, totalRusak = 0;
    produkAktif.forEach(p => {
      const terjual = k[`terjual_${p.id}`]||0;
      totalRev += terjual * (p.harga||0);
      totalTerjual += terjual;
      // bonus per kontrol = jumlah pcs bonus produk (bukan uang)
      const bonusPcs = k[`bonusInput_${p.id}`] !== undefined ? Number(k[`bonusInput_${p.id}`]) : (p.bonus||0);
      totalBonus += bonusPcs;
      totalRusak += Number(k[`rusak_${p.id}`]||0);
    });
    return { ...k, tokoNama:toko?.nama||"?", ruteNama:rute?.nama||"?",
      wilayahNama:wilayah?.nama||"?", ruteId:rute?.id||"", wilayahId:wilayah?.id||"",
      totalRev, totalBonus, totalTerjual, totalRusak, toko, rute, wilayah };
  }), [db.kontrol, tokoByIdKontrol, ruteByIdKontrol, wilayahByIdKontrol, produkAktif]);
  const enriched = useMemo(
    () => isSalesRestricted ? enrichedSemua.filter(k => bolehWilayah(k.wilayahId)) : enrichedSemua,
    [enrichedSemua, isSalesRestricted, bolehWilayah]);

  // Filter: wilayah → rute cascade.
  // Diurutkan per Wilayah (abjad) dahulu, lalu Nama Rute (natural sort) —
  // sama seperti urutan di tab Rute — supaya dropdown filter di sini tidak
  // tampil acak sesuai urutan input/insert data mentah.
  const ruteFiltered = useMemo(() => {
    const list = filter.wilayahId
      ? ruteScope.filter(r=>r.wilayahId===filter.wilayahId)
      : ruteScope;
    return [...list].sort((a,b) => {
      const wA = (db.wilayah||[]).find(w=>w.id===a.wilayahId)?.nama||"";
      const wB = (db.wilayah||[]).find(w=>w.id===b.wilayahId)?.nama||"";
      const wCompare = wA.localeCompare(wB, "id", { sensitivity:"base" });
      if (wCompare !== 0) return wCompare;
      return naturalCompare(a.nama||"", b.nama||"");
    });
  }, [ruteScope, db.wilayah, filter.wilayahId]);

  // ✅ Deteksi "Kunjungan Berulang": toko yang dikunjungi LEBIH DARI 1 KALI
  // dalam siklus (putaran) yang SAMA — baik karena toko tutup saat kunjungan
  // pertama sehingga harus diulang, maupun sebab lain (dobel input, dsb).
  // Berbeda dengan siklusRangePerWilayah di bawah (yang cuma menghitung
  // siklus TERAKHIR untuk badge modal), di sini SELURUH histori tanggal
  // kontrol per wilayah dipecah jadi beberapa siklus, supaya kunjungan
  // berulang di siklus-siklus lama pun tetap terdeteksi, bukan cuma yang
  // sedang berjalan.
  // ⚠️ FIX BUG: sebelumnya di sini ada salinan sendiri dari algoritma
  // pemecah siklus (murni jeda tanggal), BUKAN benar-benar memakai
  // computeSiklusSegmentsPerWilayah dari dataHelpers.js seperti diklaim
  // komentar lama — jadi walau fungsi bersama itu sudah diperbaiki (lihat
  // komentar di sana: deteksi toko-diulang untuk wilayah rute pendek),
  // salinan di sini tetap memakai versi lama yang lebih lemah, membuat
  // "Kunjungan Berulang" di tab Kontrol bisa tidak sinkron dengan "Siklus
  // Wilayah" di tab Rekap. Sekarang benar-benar memanggil fungsi bersama.
  const siklusSegmentsPerWilayah = useMemo(
    () => computeSiklusSegmentsPerWilayah(enriched, db.rute),
    [enriched, db.rute]
  );

  // ✅ Tanggal MULAI siklus (putaran) kontrol yang SEDANG BERJALAN per
  // wilayah — diambil dari segmen TERAKHIR di siklusSegmentsPerWilayah.
  // Dipakai diagnostik cakupan kontrol di bawah untuk mengenali toko yang
  // baru saja diinput SAAT siklus ini berjalan (lihat cakupanDiagnostik &
  // diagnostikBaseList), supaya toko yang memang belum kebagian giliran
  // kunjungan di siklus berjalan tidak ikut ditandai "belum dikontrol".
  const cycleStartPerWilayah = useMemo(() => {
    const map = {};
    Object.entries(siklusSegmentsPerWilayah).forEach(([wilayahId, segs]) => {
      if (segs.length) map[wilayahId] = segs[segs.length - 1].start;
    });
    return map;
  }, [siklusSegmentsPerWilayah]);

  // ✅ Cek apakah sebuah toko "baru diinput SAAT siklus kontrol berjalan" —
  // yaitu toko dengan tanggalMasuk (tanggal didaftarkan sbg toko Baru) yang
  // jatuh di dalam/​setelah tanggal mulai siklus berjalan wilayahnya. Toko
  // seperti ini belum kebagian giliran kunjungan di siklus berjalan, jadi
  // tidak adil ditandai "belum pernah/belum dikontrol dalam rentang waktu".
  function isTokoBaruSiklusBerjalan(t) {
    if (!t.tanggalMasuk) return false;
    const rute = (db.rute||[]).find(r=>r.id===t.ruteId);
    if (!rute) return false;
    const cycleStart = cycleStartPerWilayah[rute.wilayahId];
    if (!cycleStart) return false; // wilayah belum ada histori kontrol sama sekali
    return t.tanggalMasuk >= cycleStart;
  }

  // Set berisi id entri kontrol yang tokonya punya >1 kunjungan dalam siklus
  // yang sama (dipakai filter "Kunjungan Berulang" di bawah).
  const kunjunganBerulangIds = useMemo(() => {
    const counter = {};
    enriched.forEach(k => {
      if (!k.tokoId || !k.wilayahId || !k.tanggal) return;
      const segs = siklusSegmentsPerWilayah[k.wilayahId] || [];
      const segIdx = segs.findIndex(s => k.tanggal >= s.start && k.tanggal <= s.end);
      const key = `${k.tokoId}|||${segIdx}`;
      (counter[key] ||= []).push(k.id);
    });
    const ids = new Set();
    Object.values(counter).forEach(list => { if (list.length > 1) list.forEach(id => ids.add(id)); });
    return ids;
  }, [enriched, siklusSegmentsPerWilayah]);

  // Urutan (createdAt lalu id) & teks ter-normalisasi dihitung SEKALI per perubahan data,
  // bukan per ketukan. Hasil identik dengan logika lama (diuji: tests/kontrol-filter.test.mjs).
  const enrichedUrut = useMemo(() => urutkanKontrol(enriched), [enriched]);
  const indeksKontrol = useMemo(() => bangunIndeksKontrol(enrichedUrut), [enrichedUrut]);
  const data = useMemo(
    () => saringKontrol(enrichedUrut, indeksKontrol, filter, kunjunganBerulangIds),
    [enrichedUrut, indeksKontrol, filter, kunjunganBerulangIds]);

  // Daftar nama Sales pelapor yang pernah dipakai (unik, tidak peka huruf besar/kecil)
  // — untuk filter dan saran isian di form.
  const salesOpts = useMemo(() => {
    const seen = new Map();
    enriched.forEach(k => {
      const n = String(k.salesPelapor||"").trim();
      if (n && !seen.has(normTxt(n))) seen.set(normTxt(n), n);
    });
    return [...seen.values()].sort((a,b)=>a.localeCompare(b)).map(n => ({ value:n, label:n }));
  }, [enriched]);

  // ✅ Sales yang bertugas per wilayah — supaya kolom/filter Sales Pelapor tidak
  // menampilkan nama sales dari wilayah lain.
  // Nama utama (terisi otomatis) diambil berurutan dari:
  //   1. "Sales Bertugas" di Master Wilayah (diganti di sana kalau sales berganti),
  //   2. pengguna ber-role Sales yang wilayah tugasnya wilayah ini,
  //   3. nama pelapor pada kontrol TERBARU di wilayah ini.
  // Daftar pilihan = nama utama + nama yang pernah melapor di wilayah ini saja.
  // Bentuk: { [wilayahId]: { utama: "Budi", opsi: ["Budi", ...] } }
  const salesPerWilayah = useMemo(() => {
    const riwayat = {}; // wilayahId -> [{ nama, waktu }]
    enriched.forEach(k => {
      const n = String(k.salesPelapor||"").replace(/\s+/g," ").trim();
      if (!n || !k.wilayahId) return;
      (riwayat[k.wilayahId] ||= []).push({ nama:n, waktu: `${k.tanggal||""}|${String(k.createdAt||0).padStart(15,"0")}` });
    });
    const penggunaSales = {};
    (db.pengguna||[]).filter(p => p.role === "Sales" && String(p.nama||"").trim())
      .sort((a,b) => String(a.nama).localeCompare(String(b.nama)))
      .forEach(p => wilayahPengguna(p).forEach(wid => { (penggunaSales[wid] ||= []).push(String(p.nama).replace(/\s+/g," ").trim()); }));
    const hasil = {};
    (db.wilayah||[]).forEach(w => {
      const terbaru = [...(riwayat[w.id]||[])].sort((a,b) => b.waktu.localeCompare(a.waktu)).map(r => r.nama);
      const dariWilayah = String(w.salesNama||"").replace(/\s+/g," ").trim();
      const utama = dariWilayah || penggunaSales[w.id]?.[0] || terbaru[0] || "";
      const seen = new Set();
      const opsi = [utama, dariWilayah, ...(penggunaSales[w.id]||[]), ...terbaru].filter(n => {
        const key = normTxt(n);
        if (!key || seen.has(key)) return false;
        seen.add(key); return true;
      });
      hasil[w.id] = { utama, opsi };
    });
    return hasil;
  }, [enriched, db.wilayah, db.pengguna]);
  // Wilayah dari sebuah toko (toko → rute → wilayah), sama seperti `enriched`.
  const wilayahIdDariToko = (tokoId) => {
    const t = tokoByIdKontrol.get(tokoId);
    return (t && ruteByIdKontrol.get(t.ruteId)?.wilayahId) || "";
  };

  // ✅ Penjualan Luar Rute yang cocok dengan filter Wilayah/Rute/Bulan yang
  // sedang aktif di tab ini — dipakai supaya ringkasan Revenue, ringkasan
  // per Produk, dan hasil Ekspor Kontrol Bulanan ikut ter-update sesuai
  // kontribusi luar rute, bukan cuma menghitung entri kontrol saja.
  // Kalau filter Rute spesifik dipilih, hanya luar rute yang ruteId-nya
  // sudah cocok dengan rute tsb yang ikut dihitung (konsisten dengan
  // logika Rekap & daftar Penjualan Luar Rute di bawah).
  const luarRuteData = useMemo(() => {
    // ✅ FIX: Penjualan Luar Rute tidak terikat toko manapun (tidak ada field
    // nama/kode toko sama sekali di record ini) — jadi kalau sedang mencari
    // toko tertentu (filter.q terisi), entri Luar Rute TIDAK relevan dan
    // harus dikosongkan. Sebelumnya field ini tidak ikut disaring filter.q,
    // sehingga Rev/Bonus di ringkasan header masih ikut menambahkan seluruh
    // Penjualan Luar Rute walau sedang mencari 1 toko spesifik — bikin
    // angkanya tidak sinkron dengan hasil pencarian yang tampil di tabel.
    if (filter.q) return [];
    return (db.penjualanLuar||[])
      .filter(pl =>
        bolehWilayah(pl.wilayahId) &&
        (!filter.wilayahId || pl.wilayahId === filter.wilayahId) &&
        (!filter.ruteId    || pl.ruteId    === filter.ruteId) &&
        (!filter.bulan     || pl.tanggal?.startsWith(filter.bulan)) &&
        (!filter.tanggal   || pl.tanggal === filter.tanggal) &&
        (!filter.dari      || pl.tanggal >= filter.dari) &&
        (!filter.sampai    || pl.tanggal <= filter.sampai)
      )
      .map(pl => {
        let totalRev = 0, totalBonus = 0;
        produkAktif.forEach(p => {
          totalRev += Number(pl[`terjual_${p.id}`]||0) * (p.harga||0);
          totalBonus += Number(pl[`bonusInput_${p.id}`]||0);
        });
        const wilayahNama = (db.wilayah||[]).find(w=>w.id===pl.wilayahId)?.nama || "";
        const ruteNama = (db.rute||[]).find(r=>r.id===pl.ruteId)?.nama || "";
        return { ...pl, totalRev, totalBonus, wilayahNama, ruteNama };
      });
  }, [db.penjualanLuar, produkAktif, filter.wilayahId, filter.ruteId, filter.bulan, filter.tanggal, filter.dari, filter.sampai, filter.q, bolehWilayah]);

  // ✅ FIX SINKRONISASI: Penjualan Luar Rute tidak punya konsep "Status
  // Kunjungan" (Toko Tutup/Tidak Terjual/Bermasalah/Isi Manual), rentang
  // Jumlah Terjual per entri, atau "Kunjungan Berulang" — filter-filter itu
  // murni menyaring ENTRI KONTROL BULANAN yang tokonya benar-benar
  // dikunjungi. Sebelumnya luarRuteData tetap ikut dijumlahkan ke Total
  // Revenue/Bonus header, ringkasan per Produk, dan Ekspor walau salah satu
  // filter itu aktif — akibatnya, misalnya memfilter "🔵 Toko Tutup" (yang
  // seharusnya tidak ada penjualan produk sama sekali) tetap menampilkan
  // beberapa pcs terjual, karena itu sebenarnya penjualan luar rute yang
  // tidak ada hubungannya dengan status kunjungan toko. Saat salah satu
  // filter audit ini aktif, entri Luar Rute dikosongkan di sini supaya
  // semua ringkasan yang bergantung padanya tetap sinkron dengan filter.
  const adaFilterAuditKunjungan = !!filter.salesPelapor || !!filter.catatanStatus || filter.minJumlah !== "" || filter.maxJumlah !== "" || !!filter.kunjunganBerulang;
  const luarRuteDataForSummary = adaFilterAuditKunjungan ? ARR_KOSONG : luarRuteData;

  // ✅ RINGKASAN TANGGAL KONTROL — daftar tanggal (dalam Wilayah/Rute/Bulan
  // yang sedang difilter) yang punya minimal satu entri Kontrol, lengkap
  // dengan Rute & Wilayah yang dikontrol pada tanggal tsb. Berguna untuk
  // menyisir tanggal kontrol yang SUDAH BERLALU tanpa harus tebak-tebak —
  // tinggal klik salah satu tanggal untuk langsung menyaring tabel ke
  // tanggal itu (mengisi filter "Tgl Kontrol" di atas).
  // Sengaja TIDAK ikut filter.tanggal/q/catatanStatus/minJumlah/maxJumlah/
  // kunjunganBerulang supaya kartu ini tetap menampilkan GAMBARAN PENUH
  // sebulan (semua tanggal yang ada entrinya), bukan cuma tanggal yang
  // kebetulan lolos filter detail lain.
  const ringkasanTanggalKontrol = useMemo(
    () => ringkasanPerTanggal(enriched, { wilayahId: filter.wilayahId, ruteId: filter.ruteId, bulan: filter.bulan }),
    [enriched, filter.wilayahId, filter.ruteId, filter.bulan]);

  // ✅ DIAGNOSTIK CAKUPAN KONTROL — dibuat permanen di dalam app (bukan cek
  // manual sekali-sekali lewat file backup) supaya Admin/Manajer bisa
  // memantau kapan saja:
  //  1) Toko Aktif/Baru yang BELUM PERNAH punya entri Kontrol Bulanan sama
  //     sekali (dari data kontrol yang SEDANG termuat di perangkat ini) —
  //     berguna untuk prioritas kunjungan lapangan.
  //  2) Toko yang py Stok tersimpan >0 di Master Toko TAPI tidak ada entri
  //     kontrol yang termuat — sinyal peringatan dini: BISA berarti
  //     kontrol terakhirnya ada di tahun yang belum dimuat (lihat
  //     KONTROL_LIVE_YEARS/partisi tahun di useDB), sehingga baseline stok
  //     berisiko salah kalau "Hitung Ulang Semua Stok" dijalankan.
  // Dihitung dari SELURUH db.kontrol yang termuat (bukan `data` yang sudah
  // kena filter Wilayah/Rute/Bulan di atas) supaya angkanya konsisten
  // berapa pun filter yang sedang aktif di tabel.
  const cakupanDiagnostik = useMemo(() => {
    const controlledIds = new Set((db.kontrol||[]).map(k=>k.tokoId));
    const tokoRelevan = tokoScope.filter(t => t.status==="Aktif" || t.status==="Baru");
    // ✅ Toko yang baru diinput SAAT siklus kontrol wilayahnya sedang
    // berjalan belum kebagian giliran kunjungan — jangan ikut ditandai
    // "belum pernah dikontrol" (lihat isTokoBaruSiklusBerjalan di atas).
    const belumPernah = tokoRelevan.filter(t => !controlledIds.has(t.id) && !isTokoBaruSiklusBerjalan(t));
    const berstokTanpaKontrol = belumPernah.filter(t =>
      produkAktif.some(p => Number(t[`stok_${p.id}`]||0) > 0));

    const perWilayah = {};
    const perRute = {}; // key: "Nama Rute — Nama Wilayah" → hitung per rute, bukan cuma per wilayah
    belumPernah.forEach(t => {
      const rute = (db.rute||[]).find(r=>r.id===t.ruteId);
      const wilayah = rute ? (db.wilayah||[]).find(w=>w.id===rute.wilayahId) : null;
      const namaWilayah = wilayah?.nama || t.wilayahNama || "Tidak diketahui";
      perWilayah[namaWilayah] = (perWilayah[namaWilayah]||0) + 1;
      const namaRute = rute?.nama || t.ruteNama || "Tidak diketahui";
      const keyRute = `${namaRute}|||${namaWilayah}`;
      perRute[keyRute] = (perRute[keyRute]||0) + 1;
    });
    const perWilayahSorted = Object.entries(perWilayah).sort((a,b)=>b[1]-a[1]);
    // ✅ Diurutkan per Wilayah (abjad) dulu lalu jumlah terbanyak — supaya
    // rute-rute di wilayah yang sama tetap mengelompok, bukan tercampur
    // acak hanya berdasar angka terbanyak lintas wilayah.
    const perRuteSorted = Object.entries(perRute)
      .map(([key,cnt]) => { const [rute,wilayah] = key.split("|||"); return { rute, wilayah, cnt }; })
      .sort((a,b) => a.wilayah.localeCompare(b.wilayah,"id",{sensitivity:"base"}) || b.cnt - a.cnt);

    // Tahun kontrol lama yang ADA di cloud tapi BELUM dimuat ke perangkat
    // ini — kalau ada, angka "berstokTanpaKontrol" di atas patut dicurigai
    // sebagai histori tahun lama, bukan murni toko baru yang belum dikunjungi.
    const tahunBelumDimuat = (availableKontrolYears||[])
      .filter(y => !(loadedKontrolYears||[]).includes(y));

    return { totalRelevan: tokoRelevan.length, belumPernah, berstokTanpaKontrol, perWilayahSorted, perRuteSorted, tahunBelumDimuat };
  }, [tokoScope, db.kontrol, db.rute, db.wilayah, produkAktif, availableKontrolYears, loadedKontrolYears, cycleStartPerWilayah]);

  // ✅ Rute untuk dropdown filter Diagnostik (dipersempit sesuai Wilayah yang dipilih di filter diagnostik)
  const diagnostikRuteOpts = useMemo(() => {
    const list = diagnostikFilterWilayahId
      ? ruteScope.filter(r=>r.wilayahId===diagnostikFilterWilayahId)
      : ruteScope;
    return list.map(r=>({ value:r.id, label:r.nama }));
  }, [ruteScope, diagnostikFilterWilayahId]);

  // ✅ Tanggal entri Kontrol Bulanan PALING BARU per toko (dari seluruh data
  // kontrol yang sudah termuat) — dipakai untuk mode "tidak dikontrol dalam
  // rentang waktu". Beda dengan "belum pernah" (yang cuma cek ada/tidaknya
  // entri sama sekali), ini bisa menangkap toko yang pernah dikontrol tapi
  // sudah lama tidak dikunjungi ulang.
  // ✅ Selain tanggal, ikut simpan catatanStatus dari entri PALING BARU itu
  // (mis. "masalah" = Bermasalah) — dipakai diagnostikBaseList di bawah
  // supaya toko yang kunjungan terakhirnya berstatus Bermasalah tidak ikut
  // ditandai "tidak dikontrol dalam rentang waktu" (toko Bermasalah sudah
  // punya jalur penanganannya sendiri lewat kolom Keterangan).
  const lastKontrolByToko = useMemo(() => {
    const map = {};
    (db.kontrol||[]).forEach(k => {
      if (!k.tokoId || !k.tanggal) return;
      if (!map[k.tokoId] || k.tanggal > map[k.tokoId].tanggal) {
        map[k.tokoId] = { tanggal: k.tanggal, catatanStatus: k.catatanStatus || "" };
      }
    });
    return map;
  }, [db.kontrol]);

  // ✅ Daftar dasar sebelum disaring Wilayah/Rute/pencarian — tergantung mode:
  //  - "never": toko yang TIDAK PERNAH SAMA SEKALI ada entri kontrol (sama seperti sebelumnya)
  //  - "rentang": toko Aktif/Baru yang entri kontrol TERAKHIRnya (kalau ada)
  //    lebih lama dari N hari yang lalu, ATAU belum pernah sama sekali
  //    (otomatis ikut kehitung "tidak dikontrol dalam rentang" juga).
  // ✅ Toko baru yang diinput saat siklus kontrol wilayahnya sedang berjalan,
  // dan toko yang entri kontrol TERAKHIRnya berstatus kunjungan "Bermasalah",
  // dikecualikan dari kedua mode diagnostik ini (lihat isTokoBaruSiklusBerjalan
  // & keterangan lastKontrolByToko di atas).
  const diagnostikBaseList = useMemo(() => {
    if (diagnostikMode === "never") return cakupanDiagnostik.belumPernah;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - Number(diagnostikRentangHari || 30));
    const cutoffStr = tglLokal(cutoff);
    const tokoRelevan = tokoScope.filter(t => t.status === "Aktif" || t.status === "Baru");
    return tokoRelevan.filter(t => {
      if (isTokoBaruSiklusBerjalan(t)) return false;
      const last = lastKontrolByToko[t.id];
      if (last && last.catatanStatus === "masalah") return false;
      return !last || last.tanggal < cutoffStr;
    });
  }, [diagnostikMode, diagnostikRentangHari, cakupanDiagnostik.belumPernah, tokoScope, lastKontrolByToko, cycleStartPerWilayah]);

  // ✅ Daftar "belum pernah dikontrol" setelah disaring Wilayah/Rute/pencarian —
  // dipakai baik untuk tabel "Lihat Daftar Toko" maupun tombol "Ekspor Excel",
  // supaya file yang diunduh persis sama dengan yang tampil di layar (bisa
  // dikirim langsung ke sales wilayah/rute tertentu tanpa perlu disortir manual).
  const diagnostikFiltered = useMemo(() => {
    const q = normTxt(diagnostikSearchQ||"");
    return diagnostikBaseList.filter(t => {
      if (diagnostikFilterRuteId && t.ruteId !== diagnostikFilterRuteId) return false;
      if (diagnostikFilterWilayahId && !diagnostikFilterRuteId) {
        const rute = (db.rute||[]).find(r=>r.id===t.ruteId);
        if (!rute || rute.wilayahId !== diagnostikFilterWilayahId) return false;
      }
      if (q && !normTxt(t.nama).includes(q) && !normTxt(t.kode||"").includes(q)) return false;
      return true;
    });
  }, [diagnostikBaseList, diagnostikFilterWilayahId, diagnostikFilterRuteId, diagnostikSearchQ, db.rute]);

  // Monthly view: tampilkan SEMUA toko di rute terpilih, bukan hanya yang ada entri kontrol
  // Hanya dipakai di tampilan "View per Rute" → tidak dihitung sama sekali di tampilan tabel.
  // Kontrol dikelompokkan per toko SEKALI (bukan memindai semua kontrol untuk tiap toko).
  const kontrolPerTokoEnriched = useMemo(
    () => (viewMode === "monthly" ? indeksKontrolPerToko(enriched) : null), [viewMode, enriched]);
  // View per Rute digambar bertahap: ribuan kartu sekaligus membuat SEMUA aksi di tab ini lambat.
  const [batasKartu, setBatasKartu] = useState(20);
  useEffect(() => { setBatasKartu(20); }, [filter]);
  const [halamanLuar, setHalamanLuar] = useState(1);
  useEffect(() => { setHalamanLuar(1); }, [filter]);
  const tokoPerRute = useMemo(() => {
    if (viewMode !== "monthly" || !kontrolPerTokoEnriched) return [];
    return hitungTokoPerRute({ rute: ruteScope, wilayah: db.wilayah, toko: tokoScope }, kontrolPerTokoEnriched, filter);
  }, [viewMode, ruteScope, db.wilayah, tokoScope, filter, kontrolPerTokoEnriched]);

  function getInitialStok(tokoId, produkId) {
    const toko = (db.toko||[]).find(t=>t.id===tokoId);
    return toko?.[`stok_${produkId}`] || 0;
  }

  // ✅ SINKRONISASI STOK: Master Toko ↔ Kontrol Bulanan ↔ Penyesuaian Stok
  // PENTING: "Stok Awal" yang diinput sales saat kontrol itu adalah stok
  // SETELAH etalase diisi ulang saat kunjungan itu juga (kapasitas etalase,
  // misal 24 pcs) — BUKAN sisa sebelum diisi ulang. Karena sales langsung
  // mengisi ulang etalase yang kosong tiap kontrol, stok bulan depan akan
  // KEMBALI ke kapasitas yang sama, jadi cukup dibawa apa adanya (bukan
  // dikurangi Terjual/Bonus lagi — itu cuma dipakai untuk hitung Revenue &
  // pemakaian bonus, bukan untuk menentukan sisa fisik di etalase).
  // Stok di Master Toko dihitung dari GABUNGAN dua sumber:
  //  1) "Stok Awal" pada entri Kontrol Bulanan TERAKHIR (dibawa apa adanya)
  //  2) Semua Penyesuaian Stok (Tambah/Kurang/Tarik Sebagian) yang tanggalnya
  //     SAMA ATAU SETELAH kontrol terakhir tsb — dipakai kalau kapasitas
  //     etalase berubah (mis. 24→12) atau toko ditarik semua di luar siklus
  //     kontrol rutin.
  // extraKontrolList / extraPenyesuaianList: dipakai saat dipanggil tepat
  // setelah addRecord, karena db di closure ini belum memuat data terbaru.
  // ✅ Diekstrak ke src/lib/dataHelpers.js (recalcTokoStok) supaya fitur lain
  // di luar tab ini (mis. "Update Stok Awal" di TabToko.jsx) memakai rumus
  // yang SAMA PERSIS — wrapper tipis ini cuma mengisi db/produkAktif/updateRecord
  // dari closure tab ini, supaya semua pemanggilan yang sudah ada di file ini
  // tidak perlu diubah.
  function recalcTokoStok(tokoId, extraKontrolList, extraPenyesuaianList, forceIfEmpty) {
    return recalcTokoStokShared(db, produkAktif, tokoId, updateRecord, extraKontrolList, extraPenyesuaianList, forceIfEmpty);
  }

  // ✅ Helper: dari daftar produkIds baru, hasilkan juga flag produk_<id>
  // (boolean per produk) yang dipakai Master Toko (kolom tabel & form ceklis
  // "Produk yang Dijual" di TabToko). Dua representasi ini (produkIds array
  // vs produk_<id> flags) HARUS selalu diupdate bersamaan supaya ceklis di
  // Master Toko konsisten dengan perubahan yang terjadi lewat Kontrol
  // Bulanan maupun Penyesuaian Stok — sebelumnya cuma produkIds yang
  // terupdate, jadi ceklis di tabel Master Toko tidak ikut berubah.
  function buildProdukFlagUpdates(newIds) {
    return buildProdukFlagUpdatesShared(produkAktif, newIds);
  }

  // ✅ SINKRONISASI CEKLIS "Produk yang Dijual" ↔ Stok Kontrol Bulanan
  // Sebelumnya ceklis produk di Master Toko cuma disinkron otomatis lewat
  // fitur "Penyesuaian Stok" (Tambah), TIDAK lewat kontrol bulanan biasa.
  // Sekarang disamakan:
  //  - Stok Awal diisi > 0 untuk produk yang belum ada ceklisnya → otomatis
  //    dicentang (produk baru dititip saat kunjungan).
  //  - Produk ditandai eksplisit "🔻 Ditarik" di form kontrol (bukan sekadar
  //    Stok Awal = 0, karena stok 0 juga bisa berarti "sementara habis, tetap
  //    mau dijual bulan depan") → otomatis DIHILANGKAN ceklisnya.
  // payload = data stok_${produkId}/ditarik_${produkId} dari entri kontrol
  // yang baru saja disubmit (add atau edit).
  function syncProdukIdsDariStokKontrol(tokoId, payload) {
    const toko = (db.toko||[]).find(t => t.id === tokoId);
    if (!toko) return;
    // Ambil dari flag produk_<id> (bukan array produkIds) sebagai sumber
    // kebenaran, karena itu yang benar-benar dipakai di kolom & form Master
    // Toko — sekaligus otomatis memperbaiki kalau produkIds sempat basi.
    const existingIds = produkAktif.filter(p=>toko[`produk_${p.id}`]).map(p=>p.id);
    const toAdd = [];
    const toRemove = [];
    produkAktif.forEach(p => {
      const stokBaru = Number(payload[`stok_${p.id}`] || 0);
      const ditarik = !!payload[`ditarik_${p.id}`];
      const sudahAda = existingIds.includes(p.id);
      if (stokBaru > 0 && !sudahAda) toAdd.push(p.id);
      else if (ditarik && sudahAda) toRemove.push(p.id);
    });
    if (toAdd.length === 0 && toRemove.length === 0) return;
    const newIds = existingIds.filter(id => !toRemove.includes(id)).concat(toAdd);
    updateRecord("toko", tokoId, { produkIds: newIds, ...buildProdukFlagUpdates(newIds) });
  }

  // ✅ HITUNG ULANG SEMUA STOK — dipakai setelah rumus baseline diperbaiki
  // (Stok Awal dibawa apa adanya, bukan dikurangi Terjual/Bonus lagi), supaya
  // Master Toko yang sudah kadung dihitung pakai rumus lama langsung
  // terkoreksi semua sekaligus, tanpa perlu menunggu kontrol berikutnya
  // satu-satu per toko. Penyesuaian Stok lapangan tetap diperhitungkan
  // seperti biasa (logika di recalcTokoStok tidak berubah untuk bagian itu).
  function recalcAllTokoStok() {
    const tokoIds = [...new Set((db.kontrol||[]).map(k=>k.tokoId))];
    if (!tokoIds.length) { alert("Belum ada data kontrol untuk dihitung."); return; }
    if (!confirm(`Hitung ulang stok untuk ${tokoIds.length} toko yang pernah dikontrol? Ini akan menimpa nilai Stok di Master Toko sesuai data kontrol & penyesuaian yang sudah ada.`)) return;
    tokoIds.forEach(tokoId => recalcTokoStok(tokoId));
    alert(`Selesai — stok ${tokoIds.length} toko sudah dihitung ulang.`);
  }

  function openPenyesuaian(tokoId) {
    const today = tglLokal();
    const initial = { tokoId: tokoId||"", tanggal: today, jenis:"Tambah", catatan:"", dicatatOleh:"" };
    produkAktif.forEach(p => { initial[`jumlah_${p.id}`] = 0; });
    setPenyesuaianForm(initial);
    setPenyesuaianModal(true);
  }

  function submitPenyesuaian() {
    const pforn = penyesuaianForm;
    if (!pforn?.tokoId || !pforn?.tanggal) return alert("Toko & Tanggal wajib diisi");
    if (isSalesRestricted) {
      const tokoObj = (db.toko||[]).find(t=>t.id===pforn.tokoId);
      const ruteObj = tokoObj ? (db.rute||[]).find(r=>r.id===tokoObj.ruteId) : null;
      if (!bolehWilayah(ruteObj?.wilayahId)) {
        return alert("Sebagai Sales, kamu hanya boleh mengajukan penyesuaian stok untuk toko di wilayahmu sendiri.");
      }
    }
    const adaJumlah = produkAktif.some(p => Number(pforn[`jumlah_${p.id}`]||0) > 0);
    if (!adaJumlah) return alert("Isi minimal 1 jumlah produk yang disesuaikan");
    const payload = { ...pforn };
    produkAktif.forEach(p => { payload[`jumlah_${p.id}`] = Number(pforn[`jumlah_${p.id}`]||0); });
    // ⚠️ FIX ID-COLLISION: pengajuan ini bisa datang dari beberapa Sales
    // sekaligus di lapangan (offline) — genId() (nomor urut lokal) bisa
    // menghasilkan id sama & saling menimpa pengajuan saat sync.
    const newId = genUniqueId("PZ");
    // ✅ WORKFLOW PERSETUJUAN: pengajuan dari Sales masuk status "menunggu"
    // dulu (tidak langsung mengubah stok), dan otomatis "disetujui" sendiri
    // kalau dalam 24 jam tidak ada penolakan dari Admin/Manajer. Pengajuan
    // dari Admin/Manajer langsung disetujui (tidak perlu approval sendiri).
    const newEntry = {
      ...payload, id:newId,
      status: butuhPersetujuan ? "menunggu" : "disetujui",
      autoApproveAt: butuhPersetujuan ? (Date.now() + 24*60*60*1000) : null,
    };
    addRecord("penyesuaian", newEntry);

    // ✅ Produk baru yang dititipkan: kalau jenis "Tambah" dan ada produk dengan
    // jumlah > 0 yang BELUM terdaftar di "Produk yang Dijual" toko ini, otomatis
    // daftarkan produk tsb ke profil toko (Master Toko) supaya langsung muncul
    // di form Kontrol bulan berikutnya — admin tidak perlu bolak-balik ke Tab Toko.
    if (pforn.jenis === "Tambah") {
      const toko = (db.toko||[]).find(t=>t.id===pforn.tokoId);
      if (toko) {
        // Sumber kebenaran: flag produk_<id>, bukan array produkIds (lihat
        // catatan di buildProdukFlagUpdates).
        const existingIds = produkAktif.filter(p=>toko[`produk_${p.id}`]).map(p=>p.id);
        const produkBaruIds = produkAktif
          .filter(p => Number(pforn[`jumlah_${p.id}`]||0) > 0 && !existingIds.includes(p.id))
          .map(p=>p.id);
        if (produkBaruIds.length > 0) {
          const newIds = [...existingIds, ...produkBaruIds];
          updateRecord("toko", toko.id, { produkIds: newIds, ...buildProdukFlagUpdates(newIds) });
        }
      }
    } else if (pforn.jenis === "Tarik") {
      // ✅ "Tarik Sebagian Produk" = aksi eksplisit menandai produk ditarik dari
      // toko ini, jadi otomatis hilangkan ceklis "Produk yang Dijual".
      // Sengaja TIDAK berlaku untuk jenis "Kurang", karena "Kurang" dipakai
      // untuk penyesuaian kapasitas etalase biasa (mis. 24→12), produk tsb
      // tetap mau dijual di toko itu meski jumlahnya berkurang.
      const toko = (db.toko||[]).find(t=>t.id===pforn.tokoId);
      if (toko) {
        // Sumber kebenaran: flag produk_<id>, bukan array produkIds (lihat
        // catatan di buildProdukFlagUpdates).
        const existingIds = produkAktif.filter(p=>toko[`produk_${p.id}`]).map(p=>p.id);
        const produkDitarikIds = produkAktif
          .filter(p => Number(pforn[`jumlah_${p.id}`]||0) > 0 && existingIds.includes(p.id))
          .map(p=>p.id);
        if (produkDitarikIds.length > 0) {
          const newIds = existingIds.filter(id=>!produkDitarikIds.includes(id));
          updateRecord("toko", toko.id, { produkIds: newIds, ...buildProdukFlagUpdates(newIds) });
        }
      }
    }

    recalcTokoStok(pforn.tokoId, undefined, [...(db.penyesuaian||[]), newEntry]);
    setPenyesuaianModal(false);
    setPenyesuaianForm(null);
  }

  // ── Penjualan Luar Rute ──────────────────────────────────────────────
  // ✅ Wilayah WAJIB diisi: sales tetap bertanggung jawab atas SEMUA
  // penjualan (sesuai rute maupun di luar rute) di wilayah tugasnya, supaya
  // penjualan luar rute ini bisa ikut masuk ke Rekap Siklus wilayah terkait
  // saat siklus kontrol wilayah tsb selesai — bukan cuma "mengambang" tanpa
  // wilayah seperti sebelumnya.
  function openLuarRute() {
    const today = tglLokal();
    const initial = { tanggal:today, keterangan:"", dicatatOleh:"", wilayahId: filter.wilayahId||wilayahDefault, ruteId: filter.ruteId||"" };
    const widAwal = initial.wilayahId;
    if (widAwal) initial.dicatatOleh = salesPerWilayah[widAwal]?.utama || "";
    salesLuarManualRef.current = false;
    produkAktif.forEach(p => { initial[`terjual_${p.id}`] = 0; initial[`bonusInput_${p.id}`] = 0; });
    setLuarRuteForm(initial);
    setFotoLuar({});
    setLuarRuteModal(true);
  }
  function submitLuarRute(lokasi) {
    const lforn = luarRuteForm;
    if (!lforn?.tanggal) return alert("Tanggal wajib diisi");
    if (cekTutupBuku(lforn.tanggal)) return;
    if (!lforn?.wilayahId) return alert("Wilayah wajib diisi — penjualan luar rute tetap menjadi tanggung jawab sales di wilayah tugasnya");
    if (isSalesRestricted && !bolehWilayah(lforn.wilayahId)) {
      return alert("Sebagai Sales, kamu hanya boleh mencatat penjualan luar rute untuk wilayahmu sendiri.");
    }
    const adaTerjualLuar = produkAktif.some(p => Number(lforn[`terjual_${p.id}`]||0) > 0);
    if (!adaTerjualLuar) return alert("Isi minimal 1 jumlah produk yang terjual");
    const payload = { ...lforn };
    produkAktif.forEach(p => {
      payload[`terjual_${p.id}`] = Number(lforn[`terjual_${p.id}`]||0);
      payload[`bonusInput_${p.id}`] = Number(lforn[`bonusInput_${p.id}`]||0);
    });
    // ⚠️ FIX ID-COLLISION: pencatatan ini bisa datang dari beberapa Sales
    // sekaligus di lapangan (offline) — genId() (nomor urut lokal) bisa
    // menghasilkan id sama & saling menimpa data penjualan saat sync.
    const newId = genUniqueId("PLR");
    const newEntryLuar = { ...payload, id:newId, createdAt: Date.now() };
    if (harusLokasi && !lokasi) return;
    catatLokasi(newId, "luar", null, lokasi);
    // Jurnal hanya boleh ditulis Admin/Manajer (lihat Rules). Entri dari Sales diberi tanda
    // tindakLanjut dan jurnalnya diposting oleh perangkat Admin/Manajer.
    if (isManajer) { addRecord("penjualanLuar", newEntryLuar); postJurnalPenjualanLuar(newEntryLuar); }
    else addRecord("penjualanLuar", { ...newEntryLuar, tindakLanjut: true });
    setLuarRuteModal(false);
    setLuarRuteForm(null);
    const slots = SLOT_KEYS.filter(k => fotoLuar[k]);
    const gagal = [];
    (async () => {
      for (const slot of slots) {
        try { await tambahFotoAntrean({ kontrolId: newId, slot, file: fotoLuar[slot], jenis: "luar" }); }
        catch (e) { gagal.push(`${slot}: ${e?.message || "gagal"}`); }
      }
      setFotoLuar({});
      if (gagal.length) alert(`Penjualan tersimpan, tetapi sebagian foto gagal disiapkan (${gagal.join("; ")}).`);
      if (isSalesRestricted) setKirimWa({ id: newId, luar: true, jumlahFoto: slots.length - gagal.length }); // tawarkan kirim
    })();
  }
  function deleteLuarRute(id) {
    // 🔒 Rules v16: Sales TIDAK boleh menghapus penjualan luar rute. Alasannya
    // akuntansi, bukan sekadar izin: jurnalnya sudah diposting dan perangkat
    // Sales tidak bisa membaca jurnalUmum, jadi jurnal itu tidak bisa dibatalkan
    // (void) dari sini — menghapus hanya akan meninggalkan jurnal yatim dan
    // pendapatan di neraca tetap terhitung. Koreksi lewat Admin/Manajer.
    if (isSalesRestricted) {
      alert("Penjualan luar rute yang sudah dicatat tidak bisa dihapus oleh Sales. Minta Admin/Manajer untuk mengoreksinya.");
      return;
    }
    if (!confirm("Hapus catatan penjualan luar rute ini? Tindakan ini permanen.")) return;
    const rec = (db.penjualanLuar||[]).find(r=>r.id===id);
    if (rec && cekTutupBuku(rec.tanggal)) return;
    voidJurnalSumber("penjualanLuar", id, "Penjualan Luar Rute dihapus");
    deleteRecord("penjualanLuar", id);
  }


  const adaTerjual = useMemo(() =>
    produkAktif.some(p => Number(form[`terjual_${p.id}`]||0) > 0)
  , [form, produkAktif]);

  // ✅ Toko yang semula "Tutup"/"Tidak Terjual" lalu dikunjungi lagi di hari yang sama dan ternyata
  // ada yang terjual: hasil kontrol lama cukup DIEDIT (bukan input baru). Begitu kolom Terjual terisi,
  // status kunjungan otomatis kembali ke "Terjual" (tanpa catatan status) — tidak perlu diubah manual.
  useEffect(() => {
    if (modal !== "add" && modal !== "edit") return;
    const baru = statusSetelahPenjualan(form.catatanStatus, adaTerjual);
    if (baru === (form.catatanStatus || "")) return;
    const lama = CATATAN_STATUS[form.catatanStatus]?.label || form.catatanStatus;
    setForm(p => ({ ...p, catatanStatus: baru }));
    setInfoStatusOtomatis(`Status kunjungan otomatis diubah dari "${lama}" menjadi "Terjual" karena ada produk yang terjual.`);
  }, [modal, adaTerjual, form.catatanStatus]);

  // Foto draft → kompres → antrean lokal (IndexedDB). Upload ke Cloudinary & penulisan token ke
  // record dikerjakan useAntreanFoto di level App (tahan offline / pindah tab).
  async function antrekanFoto(kontrolId) {
    const slots = SLOT_KEYS.filter(k => fotoDraft[k]);
    if (!slots.length) return;
    const gagal = [];
    for (const slot of slots) {
      try { await tambahFotoAntrean({ kontrolId, slot, file: fotoDraft[slot] }); }
      catch (e) { gagal.push(`${slot}: ${e?.message || "gagal"}`); }
    }
    if (gagal.length) alert(`Kontrol tersimpan, tetapi sebagian foto gagal disiapkan (${gagal.join("; ")}). Buka Edit kontrol untuk mengambil ulang.`);
  }

  function openAdd() {
    const today = tglLokal();
    const initial = { tokoId:"", tanggal:today, catatanStatus:"", catatan:"",
      // ✅ BARU: nominal uang yang benar-benar disetor toko saat kunjungan
      // ini. Kosong (bukan 0) di awal supaya tidak keliru terbaca "toko
      // belum bayar sama sekali" sebelum admin/sales benar-benar mengisi —
      // lihat catatan di kotak Estimasi Revenue untuk kapan field ini
      // "cocok" dengan estimasi vs kapan dianggap ada piutang toko.
      nominalDisetor:"", keteranganSetoran:"",
      // Terisi otomatis sesuai wilayah (Sales: wilayahnya; Admin: wilayah di filter
      // kalau ada, selain itu menyusul begitu toko/wilayah dipilih di modal).
      salesPelapor: salesPerWilayah[filter.wilayahId||wilayahDefault]?.utama || "",
      tagihanLama:"" };
    salesManualRef.current = false;
    produkAktif.forEach(p => {
      initial[`stok_${p.id}`] = 0;
      initial[`terjual_${p.id}`] = 0;
      initial[`bonusInput_${p.id}`] = p.bonus||0;
      initial[`ditarik_${p.id}`] = false;
    });
    setForm(initial);
    setFotoDraft({});
    // ✅ FIX: untuk Sales, wilayah modal SELALU dipaksa ke wilayahnya sendiri
    // (jangan ikut apa adanya filter.wilayahId, jaga-jaga kalau kosong/berubah).
    setModalFilter({ wilayahId: filter.wilayahId||wilayahDefault, ruteId: filter.ruteId||"" });
    setInfoStatusOtomatis("");
    setModal("add");
  }

  // ✅ Saat komponen ini ditanam di tempat lain (mis. panel "Cari Toko" di Tab
  // Rekap) dan induknya mengirim initialQuery yang berubah-ubah seiring user
  // mengetik, filter.q di sini ikut disinkronkan supaya hasil pencarian &
  // tombol ubah entrinya langsung update tanpa perlu ketik ulang di sini.
  useEffect(() => {
    if (initialQuery !== undefined) setFilter(p => ({ ...p, q: initialQuery }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  function openEdit(row) {
    if (isSalesRestricted) {
      const alasan = alasanTakBisaEdit((db.kontrol||[]).find(k=>k.id===row.id), { email: createdBy, tanpaPersetujuan });
      if (alasan) return alert(alasan);
    }
    const initial = { ...row, catatanStatus: row.catatanStatus||"",
      // ✅ default aman untuk entri LAMA (sebelum field setoran ini ada) —
      // supaya input Nominal Disetor tidak "uncontrolled→controlled".
      nominalDisetor: row.nominalDisetor==null ? "" : row.nominalDisetor,
      keteranganSetoran: row.keteranganSetoran||"",
      salesPelapor: row.salesPelapor||"",
      tagihanLama: row.tagihanLama==null ? "" : row.tagihanLama };
    // Entri lama yang sudah punya nama pelapor tidak ditimpa otomatis saat edit.
    salesManualRef.current = !!String(row.salesPelapor||"").trim();
    // Pastikan bonusInput tersedia
    produkAktif.forEach(p => {
      if (initial[`bonusInput_${p.id}`] === undefined) initial[`bonusInput_${p.id}`] = p.bonus||0;
      if (initial[`ditarik_${p.id}`] === undefined) initial[`ditarik_${p.id}`] = false;
    });
    setForm(initial);
    setFotoDraft({});
    setModalFilter({ wilayahId: row.wilayahId||"", ruteId: row.ruteId||"" });
    setInfoStatusOtomatis("");
    setModal("edit");
  }

  function handleTokoChange(tokoId) {
    const updates = { tokoId };
    produkAktif.forEach(p => {
      Object.assign(updates, { [`stok_${p.id}`]: getInitialStok(tokoId, p.id), [`terjual_${p.id}`]: 0,
        [`rusak_${p.id}`]: 0, [`bonusInput_${p.id}`]: p.bonus||0, [`ditarik_${p.id}`]: false });
    });
    // Sales Pelapor otomatis mengikuti wilayah toko yang dipilih (kecuali sudah diubah manual).
    const wid = wilayahIdDariToko(tokoId);
    if (wid && !salesManualRef.current) updates.salesPelapor = salesPerWilayah[wid]?.utama || "";
    setForm(prev => ({ ...prev, ...updates }));
  }

  // Tombol "Tambah" di baris toko (View per Rute): form direset sama seperti "Tambah Kontrol"
  // (foto draf, sales pelapor, setoran), lalu toko langsung dipilih.
  function openAddUntukToko(toko, ruteId, wilayahId) {
    openAdd();
    setModalFilter({ wilayahId, ruteId });
    handleTokoChange(toko.id);
  }

  // Cascade pilihan Wilayah & Rute di dalam modal Tambah/Edit Kontrol
  function handleModalWilayahChange(wilayahId) {
    setModalFilter({ wilayahId, ruteId:"" });
    setForm(p => {
      const next = { ...p, tokoId:"" };
      // Ganti wilayah → nama sales ikut wilayah baru (kosong kalau wilayah belum punya sales).
      if (wilayahId && !salesManualRef.current) next.salesPelapor = salesPerWilayah[wilayahId]?.utama || "";
      return next;
    });
  }
  function handleModalRuteChange(ruteId) {
    setModalFilter(p=>({ ...p, ruteId }));
    setForm(p=>({ ...p, tokoId:"" }));
  }
  // Pilihan nama Sales di modal: hanya sales wilayah toko/wilayah yang sedang dipilih.
  // Belum ada wilayah terpilih (Admin) → tampilkan semua nama seperti sebelumnya.
  const salesOptsModal = useMemo(() => {
    const wid = wilayahIdDariToko(form.tokoId) || modalFilter.wilayahId;
    return wid ? (salesPerWilayah[wid]?.opsi || []) : salesOpts.map(o => o.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.tokoId, modalFilter.wilayahId, salesPerWilayah, salesOpts]);
  // Pilihan di filter tab: ikut Wilayah yang sedang difilter.
  const salesOptsFilter = useMemo(() =>
    filter.wilayahId
      ? (salesPerWilayah[filter.wilayahId]?.opsi || []).map(n => ({ value:n, label:n }))
      : salesOpts
  , [filter.wilayahId, salesPerWilayah, salesOpts]);

  // Wajib foto kunjungan (Sales): hanya saat Tambah Kontrol, minimal 1 dari 3 slot. Dicek SEBELUM mengambil GPS.
  function cekFotoWajib() {
    if (!harusFoto || adaFotoDraft(fotoDraft)) return true;
    alert("Foto kunjungan wajib. Ambil minimal 1 foto (toko, produk, atau etalase) sebelum menyimpan.");
    return false;
  }
  async function denganLokasi(ref, perlu) {
    if (!perlu) return ref.current();
    if (sedangAmbilRef.current) return;
    sedangAmbilRef.current = true;
    const sesi = sesiAmbilRef.current;
    setMencariLokasi(true);
    try {
      const lokasi = await ambilLokasi();
      if (sesi === sesiAmbilRef.current) ref.current(lokasi);
    } catch (e) {
      if (sesi === sesiAmbilRef.current) alert(e.message);
    } finally {
      if (sesi === sesiAmbilRef.current) {
        sedangAmbilRef.current = false;
        setMencariLokasi(false);
      }
    }
  }
  function catatLokasi(id, jenis, tokoId, lokasi) {
    // HARUS dipanggil sebelum menyimpan kunjungannya: rules memeriksa lokasi ini sudah ada di server.
    if (lokasi) addRecord("lokasiKunjungan", { id, jenis, ...(tokoId ? { tokoId } : {}), ...lokasi, email: createdBy });
  }

  function submit(lokasi) {
    if (modal === "add" && !cekFotoWajib()) return;
    if (!form.tokoId || !form.tanggal) return alert("Toko & Tanggal wajib diisi");
    if (cekTutupBuku(form.tanggal)) return;
    // ✅ FIX (pengaman kedua): walau dropdown sudah dikunci di UI, tetap cek
    // ulang di sini sebelum simpan — kalau toko yang dipilih ternyata berada
    // di luar wilayah Sales (misal karena bug lain / state basi), tolak simpan
    // daripada diam-diam tersimpan lintas wilayah.
    if (isSalesRestricted) {
      const tokoDipilih = (db.toko||[]).find(t=>t.id===form.tokoId);
      const ruteDipilih = tokoDipilih ? (db.rute||[]).find(r=>r.id===tokoDipilih.ruteId) : null;
      if (!ruteDipilih || !bolehWilayah(ruteDipilih.wilayahId)) {
        return alert("Toko ini berada di luar wilayah Anda. Kontrol tidak dapat disimpan.");
      }
    }
    const recLama = modal==="edit" ? (db.kontrol||[]).find(k=>k.id===form.id) : null;
    const editSales = isSalesRestricted && modal==="edit";
    if (editSales) {
      const alasan = alasanTakBisaEdit(recLama, { email: createdBy, tanpaPersetujuan }, form);
      if (alasan) return alert(alasan);
    }
    // ⚠️ Validasi kontrol ganda: cegah input dobel untuk toko yang sama di
    // tanggal yang sama (kecuali entri yang sedang diedit sendiri). Tetap
    // izinkan lanjut kalau memang disengaja (mis. koreksi/kunjungan susulan),
    // tapi wajib konfirmasi eksplisit dulu.
    const duplikatKontrol = (db.kontrol||[]).some(k =>
      k.tokoId === form.tokoId && k.tanggal === form.tanggal && !(modal==="edit" && k.id===form.id)
    );
    if (duplikatKontrol) {
      const namaTokoDup = (db.toko||[]).find(t=>t.id===form.tokoId)?.nama || "Toko ini";
      const lanjut = confirm(
        `${namaTokoDup} SUDAH ada entri kontrol pada tanggal ${form.tanggal}.\n\n` +
        `Menyimpan sekarang akan menambah entri kontrol KEDUA di hari yang sama untuk toko ini.\n\n` +
        `Lanjutkan simpan?`
      );
      if (!lanjut) return;
    }
    // Status kunjungan WAJIB jika tidak ada produk terjual; opsional jika ada penjualan
    if (!adaTerjual && !form.catatanStatus) return alert("Pilih status kunjungan karena tidak ada produk yang terjual");
    // ✅ Toko berstatus kunjungan "Bermasalah" wajib diberi keterangan —
    // supaya jelas apa masalahnya (dipakai juga untuk tindak lanjut/exclude
    // dari diagnostik "belum dikontrol", lihat lastKontrolByToko di atas).
    if (form.catatanStatus === "masalah" && !String(form.catatan||"").trim()) {
      return alert("Tulis keterangan untuk toko berstatus Bermasalah");
    }
    const d = form.tanggal;
    const [y,m] = d.split("-");
    const payload = { ...form };
    // Jaring pengaman: status Tutup/Tidak Terjual tidak boleh tersimpan bila ada produk terjual.
    payload.catatanStatus = statusSetelahPenjualan(form.catatanStatus, adaTerjual);
    // Rute/wilayah TIDAK disimpan di record kontrol (lihat catatan di `enriched`): selalu
    // dihitung dari rute toko saat ini. Buang field turunan ini supaya tidak tersimpan basi.
    delete payload.ruteId;
    delete payload.wilayahId;
    // ✅ BARU: nominal setoran — kosongkan (bukan simpan angka acak) kalau
    // memang tidak diisi, supaya jelas beda antara "belum diisi" vs
    // "disetor Rp0". Kalau diisi, pastikan berupa angka valid.
    payload.nominalDisetor = form.nominalDisetor==="" || form.nominalDisetor==null
      ? "" : Number(form.nominalDisetor)||0;
    payload.keteranganSetoran = String(form.keteranganSetoran||"").trim();
    // Sales yang melapor + uang yang diterima untuk melunasi piutang kunjungan sebelumnya.
    payload.salesPelapor = String(form.salesPelapor||"").trim();
    // Penanggung produk rusak: hanya Admin/Manajer (Sales tidak pernah mengirim field ini; dikunci juga di Rules).
    // Sales dengan izin `bolehTentukanRusak` hanya mengajukan (entri baru / entri yang masih menunggu).
    // Rules menolak perubahan pada entri yang sudah berlaku.
    const salesBolehRusak = isSalesRestricted && !!bolehTentukanRusak && (modal === "add" || form.status === "menunggu");
    if (isManajer) payload.rusakTanggungan = tanggunganRusak(form);
    else if (salesBolehRusak) payload.rusakTanggungan = totalPcsRusak(form, produkAktif) > 0 ? tanggunganRusak(form) : "tidak";
    payload.tagihanLama = form.tagihanLama===""||form.tagihanLama==null ? "" : Math.max(0, Number(form.tagihanLama)||0);
    // catatanStatus tetap disimpan apa adanya (boleh ada catatan meski ada penjualan)
    // Jika user tidak pilih status apapun → biarkan kosong (= Terjual normal)
    produkAktif.forEach(p => {
      if (!produkModal.includes(p)) {
        // Produk tidak dititipkan: jangan sampai bonus bawaan ikut terhitung.
        Object.assign(payload, { [`stok_${p.id}`]: 0, [`terjual_${p.id}`]: 0, [`rusak_${p.id}`]: 0, [`bonusInput_${p.id}`]: 0, [`ditarik_${p.id}`]: false });
        return;
      }
      const ditarik = !!form[`ditarik_${p.id}`];
      // ✅ Kalau ditandai "Ditarik", paksa Stok Awal ke 0 apapun yang keisi di input
      // (mencegah sales lupa mengosongkan angka stok saat menandai produk ditarik)
      payload[`stok_${p.id}`] = ditarik ? 0 : Number(form[`stok_${p.id}`]||0);
      payload[`terjual_${p.id}`] = Number(form[`terjual_${p.id}`]||0);
      payload[`bonusInput_${p.id}`] = Number(form[`bonusInput_${p.id}`]||0);
      payload[`rusak_${p.id}`] = Math.max(0, Number(form[`rusak_${p.id}`]||0));
      payload[`ditarik_${p.id}`] = ditarik;
    });
    // ✅ WORKFLOW PERSETUJUAN (disamakan dengan Penyesuaian Stok): "Stok Awal"
    // yang diisi Sales lewat Tambah/Edit Kontrol dulu LANGSUNG mengubah stok
    // Master Toko & ceklis "Produk yang Dijual" tanpa ditinjau siapa pun.
    // Sekarang pengajuan dari Sales masuk status "menunggu" dulu (tidak
    // langsung memengaruhi Master Toko), otomatis "disetujui" sendiri kalau
    // 24 jam tidak ditinjau Admin/Manajer — persis alur Penyesuaian Stok.
    // Pengajuan dari Admin/Manajer langsung "disetujui" (tidak perlu approval).
    let sisaTagihanTakTeralokasi = 0;
    let savedId = form.id;
    // Sales tanpa persetujuan: langsung berlaku, baik menambah maupun mengoreksi entri miliknya.
    // Produk rusak yang diajukan dibayar selalu ditinjau manual, walau Sales ini bebas persetujuan.
    const tinjauRusak = salesBolehRusak && rusakButuhTinjauan(payload, produkAktif);
    const langsung = isSalesRestricted && !!tanpaPersetujuan && !tinjauRusak;
    const menunggu = isSalesRestricted && !langsung;
    const approvalFields = {
      status: menunggu ? "menunggu" : "disetujui",
      autoApproveAt: menunggu && !tinjauRusak ? (Date.now() + 24*60*60*1000) : null,
      // Jurnal & piutang hanya boleh ditulis Admin/Manajer → dikerjakan di perangkat mereka (efek tindakLanjut).
      ...(langsung ? { disetujuiOleh: "Otomatis (tanpa persetujuan)", tindakLanjut: true } : {}),
    };
    if (modal==="add") {
      // ⚠️ FIX BUG: ID kontrol dulu dihitung dari nomor urut bulan ini
      // (`${y}-${m}-NNN`) berdasarkan snapshot db lokal di browser sales.
      // Karena app ini multi-user real-time (Firebase), kalau 2 sales input
      // kontrol hampir bersamaan (toko/rute berbeda sekalipun), keduanya bisa
      // menghitung nomor urut YANG SAMA → ID sama → entri kedua MENIMPA
      // entri pertama di Firebase (path kontrol/{id} sama). Akibatnya entri
      // toko pertama "hilang" (jadi Belum Dikontrol lagi) padahal stoknya
      // sudah terlanjur dikurangi oleh recalcTokoStok sebelum tertimpa.
      // Solusi: tambahkan suffix unik (timestamp + random) yang TIDAK
      // bergantung pada hitungan data lain, jadi tidak mungkin bentrok
      // walau dua sales submit di detik yang sama.
      const uniqueSuffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      // ✅ createdAt dipakai rules Firebase & UI untuk menentukan apakah Sales
      // masih boleh menghapus langsung (entri "baru saja" dibuat, <24 jam) atau
      // harus mengajukan permintaan hapus yang ditinjau Admin/Manajer (entri lama).
      const newEntry = { ...payload, ...approvalFields, id:`${y}-${m}-${form.tokoId}-${uniqueSuffix}`, createdAt: Date.now(), ...(createdBy ? { createdBy } : {}) };
      if (harusLokasi && !lokasi) return; // modal berganti dari edit ke tambah saat menunggu
      catatLokasi(newEntry.id, "kontrol", newEntry.tokoId, lokasi);
      addRecord("kontrol", newEntry);
      savedId = newEntry.id;
      antrekanFoto(newEntry.id);
      // Sinkron stok master Toko pakai daftar kontrol + entri baru (db.kontrol di closure belum update).
      // recalcTokoStok sendiri sudah mengabaikan entri status "menunggu"/"ditolak",
      // jadi aman dipanggil selalu — baseline stok Master Toko baru berubah
      // begitu entri ini "disetujui" (manual atau otomatis 24 jam).
      recalcTokoStok(form.tokoId, [...(db.kontrol||[]), newEntry]);
      // ✅ Sinkron ceklis "Produk yang Dijual": HANYA dijalankan kalau entri
      // sudah "disetujui" (Admin/Manajer langsung) — kalau masih "menunggu"
      // (Sales), ceklis Master Toko belum boleh berubah sampai disetujui.
      if (!menunggu) syncProdukIdsDariStokKontrol(form.tokoId, payload);
      if (!langsung) syncJurnalKontrol(newEntry);
      // Cuma Admin/Manajer yang statusnya langsung "disetujui" di sini —
      // aman untuk langsung sinkron Piutang (lihat catatan izin di
      // syncPiutangSetoran). Kalau ini pengajuan Sales ("menunggu"),
      // piutangnya baru dibuat nanti saat Admin/Manajer menyetujui.
      if (!isSalesRestricted) {
        syncPiutangSetoran(newEntry);
        syncPiutangRusak(newEntry);
        sisaTagihanTakTeralokasi = sinkronTagihanLama(newEntry);
      }
    } else {
      // Sales hanya mengirim isian yang berubah (lihat lib/editKontrolSales.js).
      const updatedPayload = editSales
        ? perubahanSales(recLama, payload, { tanpaPersetujuan, tinjau: tinjauRusak })
        : { ...payload, ...approvalFields };
      updateRecord("kontrol", form.id, updatedPayload);
      antrekanFoto(form.id);
      // Sinkron stok master Toko: ganti entri lama dengan payload terbaru sebelum dihitung ulang
      const updatedList = (db.kontrol||[]).map(k => k.id===form.id ? { ...k, ...updatedPayload } : k);
      recalcTokoStok(form.tokoId, updatedList);
      if (!menunggu) syncProdukIdsDariStokKontrol(form.tokoId, payload);
      const finalRec = { ...updatedList.find(k => k.id === form.id) };
      if (!langsung) syncJurnalKontrol(finalRec);
      if (!isSalesRestricted) {
        syncPiutangSetoran(finalRec);
        syncPiutangRusak(finalRec);
        sisaTagihanTakTeralokasi = sinkronTagihanLama(finalRec);
      }
    }
    setModal(null);
    setFotoDraft({});
    // Sales tanpa persetujuan: hasilnya langsung berlaku, jadi langsung tawarkan kirim ke WhatsApp.
    if (langsung) setKirimWa({ id: savedId, jumlahFoto: SLOT_KEYS.filter(k => fotoDraft[k]).length });
    if (sisaTagihanTakTeralokasi > 0) {
      alert(`Kontrol tersimpan. Tagihan lama ${fmtRp(sisaTagihanTakTeralokasi)} MELEBIHI total piutang toko ini yang masih berjalan, jadi bagian itu tidak mengurangi piutang mana pun (tetap dihitung sebagai uang diterima). Cek kembali nominalnya kalau tidak sesuai.`);
    }
    if (tinjauRusak) {
      alert("Kontrol tersimpan. Produk rusak yang kamu ajukan dibayar menunggu persetujuan Admin/Manajer dan tidak disetujui otomatis. Piutang dan jurnalnya baru tercatat setelah disetujui.");
    } else if (menunggu) {
      alert("Kontrol tersimpan. Perubahan Stok Awal masih menunggu persetujuan Admin/Manajer (otomatis disetujui dalam 24 jam kalau tidak ditinjau) sebelum berlaku di Master Toko.");
    }
  }

  // ─── NONAKTIFKAN TOKO DARI KONTROL (logika penarikan toko) ───
  // Dipanggil saat petugas menandai toko sebagai "ditarik" / Non-Aktif langsung dari menu kontrol.
  // Proses:
  // 1. Update status toko di master toko → Non-Aktif (tersinkron ke tab Toko)
  // 2. Jika ada produk terjual di entri kontrol terakhir, stok toko otomatis dikembalikan
  //    ke stok awal (dikurangi terjual = sisa stok dikembalikan ke gudang)
  // 3. Toko tidak lagi muncul di dropdown kontrol bulan berikutnya
  // 4. Stok bisa disesuaikan manual (ditambah/dikurangi) sebelum konfirmasi
  // ✅ Submit modal Tambah Toko cepat dari Kontrol — rute/wilayah otomatis dari filter aktif
  function submitTambahToko() {
    const { nama, ruteId, status, catatan, produkIds } = tambahTokoForm;
    if (!nama || !ruteId) return alert("Nama & Rute wajib diisi");
    const ruteObj = (db.rute||[]).find(r=>r.id===ruteId);
    if (isSalesRestricted) {
      if (!bolehTambahToko) return alert("Kamu tidak punya izin menambah toko. Hubungi Admin.");
      if (!ruteObj || !bolehWilayah(ruteObj.wilayahId)) {
        return alert("Sebagai Sales, kamu hanya boleh menambahkan toko di wilayahmu sendiri.");
      }
      if (status !== "Aktif" && status !== "Baru") return alert("Status awal toko harus Aktif atau Baru.");
    }
    const isDup = (db.toko||[]).some(t =>
      t.nama.toLowerCase().trim() === nama.toLowerCase().trim() && t.ruteId === ruteId
    );
    if (isDup) return alert(`Toko "${nama}" sudah terdaftar di rute ini.`);
    const prefix = ruteObj ? "GW-"+ruteObj.nama.slice(0,3).toUpperCase()+"-" : "GW-XXX-";
    // ⚠️ FIX ID-COLLISION: tombol ini dipakai Sales di lapangan (offline),
    // jadi id TIDAK BOLEH lagi pakai genId() (nomor urut lokal) — dua Sales
    // di rute berbeda bisa dapat id sama & saling menimpa toko saat sync.
    // id sekarang genUniqueId(); nomor urut cuma dipakai untuk kode tampilan.
    // id sekarang genUniqueId(); nomor urut kode tampilan diturunkan dari
    // field `kode` (bukan `id` — lihat nextKodeCounter() di format.js,
    // ini titik yang paling rawan karena dipakai berbarengan oleh banyak
    // Sales offline hampir bersamaan, persis kondisi yang bikin kode
    // tabrakan massal sebelumnya).
    const counter = String(nextKodeCounter(db.toko)).padStart(3,"0");
    const newId = genUniqueId("T");
    const today = tglLokal();
    const tanggalMasuk = status === "Baru" ? today : null;
    // ✅ Produk yang dititip + stok awalnya langsung tersimpan sejak toko
    // dibuat — dulu harus ditambah manual belakangan lewat Penyesuaian
    // Stok. Pakai buildProdukFlagUpdates() yang sama dengan yang dipakai
    // Kontrol/Penyesuaian Stok, supaya representasi produkIds ↔ produk_<id>
    // selalu konsisten di satu tempat, tidak diduplikasi manual di sini.
    const payload = { id:newId, nama, ruteId, status, catatan, kode:prefix+counter, tanggalMasuk,
      produkIds: produkIds||[], ...buildProdukFlagUpdates(produkIds||[]),
      ...(createdBy ? { dibuatOleh: createdBy } : {}) };
    produkAktif.forEach(p => {
      payload[`stok_${p.id}`] = (produkIds||[]).includes(p.id) ? Number(tambahTokoForm[`stok_${p.id}`]||0) : 0;
    });
    addRecord("toko", payload);
    // ✅ Stok awal yang diketik punya CATATAN SENDIRI (penyesuaian bertanda
    // "stok-awal-toko") — lihat buatEntriStokAwalToko di dataHelpers.js.
    // Ditulis SETELAH toko (Firebase Rules Sales membaca ruteId toko-nya).
    const stokAwalMap = {};
    produkAktif.forEach(p => { stokAwalMap[p.id] = payload[`stok_${p.id}`]; });
    const entriStokAwal = buatEntriStokAwalToko({ tokoId:newId, tanggal: tanggalMasuk || today, stok: stokAwalMap, produkAktif, sales: butuhPersetujuan });
    if (entriStokAwal) addRecord("penyesuaian", entriStokAwal);
    // Foto toko baru → antrean foto yang sama dengan Master Toko (tahan offline). Toko sudah tersimpan;
    // kalau foto gagal disiapkan, ditambah lewat kolom "Foto" di Master Toko.
    let pesanFoto = "";
    if (fotoTokoBaru && bisaUbahFotoToko && fotoAktif()) {
      tambahFotoTokoAntrean({ tokoId:newId, file:fotoTokoBaru })
        .catch(e => alert(`Toko "${nama}" tersimpan, tetapi foto gagal disiapkan: ${e?.message || e}\nTambahkan lewat kolom "Foto" di Master Toko.`));
      pesanFoto = " Foto akan dikirim otomatis saat online.";
    }
    setFotoTokoBaru(null);
    setTambahTokoModal(false);
    setTambahTokoForm({ nama:"", ruteId:"", status:"Aktif", catatan:"", produkIds:[] });
    alert(`Toko "${nama}" berhasil ditambahkan!${pesanFoto}`);
  }

  function openTokoStatusModal(toko) {
    // ✅ FIX (lanjutan): sebelumnya tombol "Tarik Toko" ini TIDAK ada guard role
    // sama sekali, lalu ditutup total untuk Sales (Firebase menolak tulisan
    // langsung ke `statusHistory` — field itu di luar whitelist Sales — jadi
    // dulu diblokir mentah-mentah di sisi Admin/Manajer saja). Sekarang
    // disamakan dengan alur Penyesuaian Stok & Tambah Kontrol: Sales TETAP
    // boleh membuka modal ini dan mengajukan penarikan, hanya saja hasilnya
    // masuk ke koleksi "penarikanToko" berstatus "menunggu" (lihat
    // konfirmasiNonaktifkanToko) — TIDAK langsung mengubah Master Toko.
    // Admin/Manajer yang menyetujui/menolak (atau otomatis disetujui 24 jam).
    // ✅ FIX: default ke 0 (dianggap SEMUA stok ditarik/habis), bukan stok
    // saat ini — sebelumnya form ini prefill dengan stok yang masih ada,
    // sehingga kalau admin tidak sengaja tidak mengubah apapun lalu langsung
    // konfirmasi, stok di Master Toko malah TIDAK berubah sama sekali
    // (delta=0, tidak ada Penyesuaian tercatat), padahal tokonya sudah
    // dinonaktifkan. Kalau memang ada stok yang secara nyata dikembalikan ke
    // gudang, admin tinggal isi manual jumlahnya.
    const stokInit = {};
    produkAktif.forEach(p => { stokInit[p.id] = 0; });
    setStokPenarikan(stokInit);
    setTanggalPenarikan(tglLokal());
    setTokoStatusModal({ toko });
  }

  function konfirmasiNonaktifkanToko() {
    if (!tokoStatusModal) return;
    const { toko } = tokoStatusModal;
    // ✅ Tanggal PASTI penarikan (bisa digeser mundur oleh admin di modal),
    // dipakai baik untuk Penyesuaian Stok maupun riwayat status toko —
    // fallback ke hari ini kalau kosong.
    const tanggalPasti = tanggalPenarikan || tglLokal();

    // ✅ WORKFLOW PERSETUJUAN (Sales): jangan sentuh Master Toko sama sekali —
    // simpan sebagai pengajuan "menunggu" di koleksi terpisah "penarikanToko".
    // Efek nyatanya (status Non-Aktif, ceklis produk, stok) baru diterapkan
    // oleh terapkanPenarikanToko() begitu Admin/Manajer menyetujui (manual
    // atau otomatis lewat 24 jam) — persis alur Penyesuaian Stok & Tambah
    // Kontrol, supaya ketiganya konsisten.
    if (isSalesRestricted && !butuhPersetujuan) {
      if (cekTutupBuku(tanggalPasti)) return;
      const stokAkhir = {};
      produkAktif.forEach(p => { stokAkhir[`stokAkhir_${p.id}`] = Number(stokPenarikan[p.id]||0); });
      const oleh = "Otomatis (tanpa persetujuan)";
      const pk = { id: genUniqueId("PK"), tokoId: toko.id, tanggal: tanggalPasti,
        status: "disetujui", disetujuiOleh: oleh, diajukanOleh: "Sales", ...stokAkhir };
      addRecord("penarikanToko", pk);
      terapkanPenarikanToko(pk, oleh, true);
      setTokoStatusModal(null);
      setStokPenarikan({});
      alert(`Toko "${toko.nama}" sudah dinonaktifkan.`);
      if (modal && form.tokoId === toko.id) setModal(null);
      return;
    }
    if (isSalesRestricted) {
      const stokAkhirFields = {};
      produkAktif.forEach(p => { stokAkhirFields[`stokAkhir_${p.id}`] = Number(stokPenarikan[p.id]||0); });
      addRecord("penarikanToko", {
        id: genUniqueId("PK"), tokoId: toko.id, tanggal: tanggalPasti,
        status: "menunggu", autoApproveAt: Date.now() + 24*60*60*1000,
        diajukanOleh: "Sales", ...stokAkhirFields,
      });
      setTokoStatusModal(null);
      setStokPenarikan({});
      alert(`Pengajuan penarikan toko "${toko.nama}" terkirim. Menunggu persetujuan Admin/Manajer (otomatis disetujui dalam 24 jam kalau tidak ditinjau) — toko masih Aktif sampai disetujui.`);
      if (modal && form.tokoId === toko.id) setModal(null);
      return;
    }

    // Update status toko → Non-Aktif di master toko, sekaligus update stok saat penarikan
    // ✅ FIX: toko yang dinonaktifkan sudah tidak menjual produk apapun lagi —
    // kosongkan juga produkIds & ceklis produk_<id> di Master Toko (sebelumnya
    // dua field ini tidak ikut disentuh, jadi toko yang sudah Non-Aktif masih
    // tampak "menjual" produk lama dengan ceklis tercentang di tab Toko).
    // ✅ Riwayat status: catat tanggal PASTI toko ditarik — dipakai Rekap →
    // Siklus Wilayah untuk menghitung "Toko Ditarik saat Siklus Berlangsung"
    // secara akurat, bukan cuma status terkini.
    const tokoUpdates = { status: "Non-Aktif", produkIds: [], ...buildProdukFlagUpdates([]),
      statusHistory: appendStatusHistory(toko.statusHistory, "Non-Aktif", tanggalPasti, `Ditarik dari lapangan (Kontrol Bulanan) — toko "${toko.nama}"`) };

    // ✅ Catat selisih stok (sebelum vs sesudah penarikan) sebagai Penyesuaian
    // Stok otomatis — sebelumnya perubahan stok di sini langsung menimpa
    // Master Toko tanpa jejak audit sama sekali, beda dengan cara lain
    // (kontrol, penyesuaian manual) yang selalu punya riwayat. Kalau produk
    // campuran (sebagian naik, sebagian turun), dipisah jadi 2 catatan biar
    // arah (Tambah/Kurang) tetap benar per kelompok produk.
    const today = tanggalPasti;
    const naik = {}, turun = {};
    let adaNaik = false, adaTurun = false;
    produkAktif.forEach(p => {
      const sebelum = Number(toko[`stok_${p.id}`]||0);
      const sesudah = Number(stokPenarikan[p.id]||0);
      const delta = sesudah - sebelum;
      tokoUpdates[`stok_${p.id}`] = sesudah;
      if (delta > 0) { naik[`jumlah_${p.id}`] = delta; adaNaik = true; }
      else if (delta < 0) { turun[`jumlah_${p.id}`] = -delta; adaTurun = true; }
    });
    updateRecord("toko", toko.id, tokoUpdates);

    const catatanOtomatis = `Otomatis tercatat dari penarikan stok saat toko "${toko.nama}" dinonaktifkan.`;
    if (adaTurun) {
      addRecord("penyesuaian", {
        id: genUniqueId("PZ"), tokoId: toko.id, tanggal: today, jenis: "Tarik",
        catatan: catatanOtomatis, dicatatOleh: "Sistem (Nonaktifkan Toko)", ...turun,
      });
    }
    if (adaNaik) {
      addRecord("penyesuaian", {
        id: genUniqueId("PZ"), tokoId: toko.id, tanggal: today, jenis: "Tambah",
        catatan: catatanOtomatis, dicatatOleh: "Sistem (Nonaktifkan Toko)", ...naik,
      });
    }

    setTokoStatusModal(null);
    setStokPenarikan({});
    // ✅ Kalau dipicu dari dalam modal Tambah/Edit Kontrol (form.tokoId sama
    // dengan toko yang baru dinonaktifkan), tutup juga modal itu — toko sudah
    // Non-Aktif, tidak relevan lagi melanjutkan input kontrol bulanan untuknya.
    if (modal && form.tokoId === toko.id) {
      setModal(null);
    }
  }

  // ✅ BARU: Buka modal Edit Status Toko
  function openEditStatusModal(toko) {
    // ✅ FIX BUG: field `statusHistory` yang ditulis modal ini TIDAK ada di
    // whitelist field Sales pada Firebase Rules (toko/$tokoId/$field hanya
    // izinkan status/produkIds/stok_*/produk_* untuk role Sales). Tanpa guard
    // ini, Sales bisa membuka & "berhasil" submit modal secara optimistic di
    // UI, padahal tulisannya SELALU ditolak rules (statusHistory berubah
    // nilai) — perubahan lalu balik lagi diam-diam saat data real-time dari
    // Firebase masuk. Sama seperti gating "Edit Nama" toko di bawah.
    if (isSalesRestricted) { alert("Ubah status toko hanya bisa dilakukan oleh Admin/Manajer."); return; }
    setEditStatusValue(toko.status || "Aktif");
    setEditStatusCatatan("");
    setEditStatusTanggal(tglLokal());
    setEditStatusModal({ toko });
  }

  // ✅ BARU: Simpan perubahan status toko dari modal EditStatus
  function konfirmasiEditStatusToko() {
    if (!editStatusModal) return;
    const { toko } = editStatusModal;
    if (!editStatusValue) return alert("Pilih status toko terlebih dahulu.");
    const tanggalPasti = editStatusTanggal || tglLokal();
    const updates = { status: editStatusValue,
      // ✅ Riwayat status dengan tanggal PASTI yang dipilih admin — dipakai
      // Rekap → Siklus Wilayah untuk merekonstruksi status toko secara akurat.
      statusHistory: appendStatusHistory(toko.statusHistory, editStatusValue, tanggalPasti, editStatusCatatan || "Diubah lewat Edit Status Toko") };
    // ✅ FIX (audit): dulu kalau diubah ke Non-Aktif via jalur ini (bukan
    // via "Tarik Toko"), stok TIDAK diubah — dibiarkan seperti semula di
    // Master Toko. Akibatnya toko yang dinonaktifkan lewat sini terus
    // menyumbang "stok hantu" ke hitungStokSistem() (Stock Opname & Neraca)
    // selamanya, karena fungsi itu (sebelum diperbaiki) menjumlahkan stok
    // semua toko tanpa peduli status. Sekarang stok ikut dinolkan di sini
    // juga — SEKALIGUS dicatat sebagai Penyesuaian "Tarik" (status langsung
    // disetujui, sama seperti pola di terapkanPenarikanToko) supaya kalau
    // suatu saat recalcTokoStok() terpicu lagi untuk toko ini (mis. toko
    // diaktifkan ulang lalu dapat kontrol baru), angka nol ini tetap
    // "tercatat" secara resmi di riwayat penyesuaian dan tidak diam-diam
    // ditimpa balik oleh perhitungan ulang dari kontrol lama.
    let penyesuaianNonAktif = null;
    if (editStatusValue === "Non-Aktif") {
      const turun = {};
      let adaTurun = false;
      produkAktif.forEach(p => {
        const sebelum = Number(toko[`stok_${p.id}`]||0);
        updates[`stok_${p.id}`] = 0;
        if (sebelum > 0) { turun[`jumlah_${p.id}`] = sebelum; adaTurun = true; }
      });
      if (adaTurun) {
        penyesuaianNonAktif = { id: genUniqueId("PZ"), tokoId: toko.id, tanggal: tanggalPasti, jenis: "Tarik",
          catatan: `Otomatis: stok dinolkan karena toko dinonaktifkan lewat Edit Status Toko${editStatusCatatan ? ` (${editStatusCatatan})` : ""}.`,
          dicatatOleh: "Sistem (Manual)", ...turun, status: "disetujui" };
      }
    }
    updateRecord("toko", toko.id, updates);
    if (penyesuaianNonAktif) addRecord("penyesuaian", penyesuaianNonAktif);
    setEditStatusModal(null);
    setEditStatusValue("");
    setEditStatusCatatan("");
  }

  const ruteOpts = ruteFiltered.map(r=>({ value:r.id, label:r.nama }));
  const wilayahOpts = (db.wilayah||[]).filter(w=>bolehWilayah(w.id)).map(w=>({ value:w.id, label:w.nama }));

  // ✅ Opsi Rute khusus modal Penjualan Luar Rute — ikut cascade dari Wilayah
  // yang dipilih di form itu (sama seperti pola cascade Wilayah → Rute di
  // form lain), supaya sales bisa (opsional) menandai rute mana yang
  // sebenarnya jadi sumber penjualan luar rute tsb.
  const luarRuteRuteOpts = useMemo(() => {
    const wid = luarRuteForm?.wilayahId;
    const list = wid ? ruteScope.filter(r=>r.wilayahId===wid) : ruteScope;
    return [...list]
      .sort((a,b)=>naturalCompare(a.nama||"", b.nama||""))
      .map(r=>({ value:r.id, label:r.nama }));
  }, [ruteScope, luarRuteForm?.wilayahId]);

  // Opsi Rute & Toko di dalam modal Tambah/Edit Kontrol — mengikuti cascade Wilayah → Rute → Toko
  const modalRuteOpts = useMemo(() => {
    let list = modalFilter.wilayahId
      ? ruteScope.filter(r=>r.wilayahId===modalFilter.wilayahId)
      : ruteScope;
    return [...list].sort((a,b) => {
      const wA = (db.wilayah||[]).find(w=>w.id===a.wilayahId)?.nama||"";
      const wB = (db.wilayah||[]).find(w=>w.id===b.wilayahId)?.nama||"";
      const wCompare = wA.localeCompare(wB, "id", { sensitivity:"base" });
      if (wCompare !== 0) return wCompare;
      return naturalCompare(a.nama||"", b.nama||"");
    }).map(r=>({ value:r.id, label:r.nama }));
  }, [ruteScope, db.wilayah, modalFilter.wilayahId]);

  // ✅ Rentang siklus per wilayah — pakai algoritma bersama yang SAMA
  // dengan "Siklus Wilayah" di Rekap (lib/dataHelpers.js →
  // computeSiklusSegmentsPerWilayah): ambil segmen TERAKHIR (siklus yang
  // sedang berjalan) untuk wilayah itu. Periode kontrol TIDAK selalu pas 1
  // bulan kalender — bisa maju-mundur tanggalnya, jadi definisinya harus
  // ikut yang dipakai Rekap, bukan sekadar potong "YYYY-MM". Tanggal yang
  // sedang diisi di form (form.tanggal) ikut disertakan sebagai entri
  // "draft" sebelum dihitung, supaya badge langsung bereaksi begitu
  // tanggal diisi/diganti walau belum tersimpan.
  // ⚠️ FIX BUG: sebelumnya di sini ADA salinan sendiri dari algoritma
  // pemecah siklus (mundur dari tanggal terakhir, murni berdasar jeda
  // tanggal) — punya kelemahan yang sama dengan bug lama di
  // computeSiklusSegmentsPerWilayah: untuk wilayah rute PENDEK (siklus
  // berikutnya mulai lagi kurang dari sebulan tanpa jeda panjang), badge
  // "siklus berjalan" ini bisa salah mundur MELEWATI batas siklus
  // sebelumnya (karena jeda tanggalnya memang selalu rapat), ikut
  // menganggap kunjungan dari putaran SEBELUMNYA sebagai bagian siklus
  // yang sedang berjalan. Sekarang memakai fungsi bersama yang sudah
  // dilengkapi deteksi toko-diulang, supaya batas siklusnya konsisten.
  // ⚡ Siklus dasar (tanpa draft) sudah dihitung di `siklusSegmentsPerWilayah`. Entri draft dari form
  // hanya bisa mengubah siklus SATU wilayah, jadi cukup wilayah itu yang dihitung ulang — sebelumnya
  // seluruh riwayat kontrol diolah ulang tiap kali toko dipilih.
  const siklusDraft = useMemo(() => {
    let wilayahAnchor = "";
    if (modal && form.tanggal) wilayahAnchor = wilayahIdDariToko(form.tokoId) || modalFilter.wilayahId;
    return rentangSiklusDenganDraft(siklusSegmentsPerWilayah, enriched, db.rute, wilayahAnchor, form.tanggal, form.tokoId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siklusSegmentsPerWilayah, enriched, db.rute, tokoByIdKontrol, ruteByIdKontrol, modal, form.tanggal, form.tokoId, modalFilter.wilayahId]);
  // Identitas objek hanya berganti kalau rentangnya benar-benar berubah → daftar toko tidak disusun ulang sia-sia.
  const kunciSiklus = Object.entries(siklusDraft).map(([w, s]) => `${w}:${s.start}:${s.end}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const siklusRangePerWilayah = useMemo(() => siklusDraft, [kunciSiklus]);

  // ⚡ OPTIMISASI PERFORMA (dengan toko ~5000 & kontrol yang terus bertambah
  // per siklus): versi sebelumnya, untuk SETIAP toko di dropdown, men-scan
  // ULANG SELURUH array db.kontrol dua kali (`sudahDikontrol` pakai
  // `.some()`, `entriSiklusIni` pakai `.filter()`) plus `.find()` rute per
  // toko — O(toko × kontrol). Ini dropdown yang paling sering dibuka admin
  // (tiap kali mau input kontrol baru), jadi paling terasa "stuck"-nya.
  // Fix: kelompokkan kontrol per tokoId SEKALI (`kontrolByTokoMap`), dan
  // buat Map rute by id — supaya tiap toko cuma perlu cek kontrol miliknya
  // sendiri (biasanya cuma beberapa entri per bulan), bukan scan semua.
  const kontrolByTokoMap = useMemo(() => {
    const m = new Map();
    (db.kontrol||[]).forEach(k => {
      if (!k.tokoId) return;
      if (!m.has(k.tokoId)) m.set(k.tokoId, []);
      m.get(k.tokoId).push(k);
    });
    return m;
  }, [db.kontrol]);
  const ruteByIdForModal = useMemo(() => new Map((db.rute||[]).map(r => [r.id, r])), [db.rute]);

  // ⚡ Form muncul dulu, daftar toko (ribuan) disusun di render berikutnya berprioritas rendah.
  const modalSiap = useDeferredValue(modal);
  const modalTokoOpts = useMemo(() => {
    if (!modalSiap) return ARR_KOSONG;
    // Tampilkan toko Aktif DAN Baru di dropdown kontrol (jangan tampilkan Non-Aktif)
    // Label disertai badge status supaya petugas langsung tahu statusnya tanpa buka tab Toko.
    // tokoScope: Sales hanya toko di wilayahnya sendiri.
    let list = tokoScope.filter(t => t.status === "Aktif" || t.status === "Baru");
    if (modalFilter.ruteId) {
      list = list.filter(t=>t.ruteId===modalFilter.ruteId);
    } else if (modalFilter.wilayahId) {
      const ruteIds = (db.rute||[]).filter(r=>r.wilayahId===modalFilter.wilayahId).map(r=>r.id);
      list = list.filter(t=>ruteIds.includes(t.ruteId));
    }
    const tglCek = form.tanggal;
    return list.map(t => {
      const statusBadge = t.status === "Baru" ? " 🆕 [BARU]" : t.status === "Aktif" ? "" : ` [${t.status}]`;
      const kontrolToko = kontrolByTokoMap.get(t.id) || []; // sudah dipersempit ke toko ini saja
      const sudahDikontrol = !!tglCek && kontrolToko.some(k =>
        k.tanggal === tglCek && !(modal==="edit" && k.id===form.id)
      );
      let extraBadge = null;
      if (!sudahDikontrol) {
        const ruteToko = ruteByIdForModal.get(t.ruteId) || null;
        const siklus = ruteToko ? siklusRangePerWilayah[ruteToko.wilayahId] : null;
        if (siklus) {
          const entriSiklusIni = kontrolToko.filter(k =>
            k.tanggal >= siklus.start && k.tanggal <= siklus.end && !(modal==="edit" && k.id===form.id)
          );
          if (entriSiklusIni.length === 0) {
            extraBadge = { label: "Belum Kontrol", title: `Belum ada entri kontrol untuk toko ini di siklus berjalan (${siklus.start} s/d ${siklus.end})`, color: T.red, bg: T.redLt };
          } else if (entriSiklusIni.every(k => k.catatanStatus === "tutup")) {
            extraBadge = { label: "Tutup, Perlu Diulang", title: "Semua kunjungan di siklus berjalan ketemu toko tutup — belum ada kontrol yang berhasil", color: T.orange, bg: T.orangeLt };
          }
        }
      }
      // ✅ Badge "Pernah Bermasalah" — independen dari extraBadge di atas (yang
      // fokus ke siklus berjalan): ini menandai toko yang di RIWAYAT kontrolnya
      // (kapan pun, siklus mana pun) pernah punya entri berstatus "masalah"
      // (Bermasalah), supaya petugas tetap waspada meski toko itu sudah
      // "Sudah"/berhasil dikontrol di siklus berjalan. Makanya ditampilkan
      // berdampingan, bukan menggantikan sudahDikontrol/extraBadge.
      const pernahBermasalah = kontrolToko.some(k =>
        k.catatanStatus === "masalah" && !(modal==="edit" && k.id===form.id)
      );
      const secondaryBadge = pernahBermasalah
        ? { label: "Pernah Bermasalah", title: "Toko ini pernah tercatat berstatus Bermasalah pada kontrol sebelumnya", color: CATATAN_STATUS.masalah.color, bg: CATATAN_STATUS.masalah.bg }
        : null;
      return { value:t.id, label: `${t.nama}${statusBadge}${t.kode?` (${t.kode})` :""}`, sudahDikontrol, extraBadge, secondaryBadge };
    });
  }, [tokoScope, db.rute, kontrolByTokoMap, ruteByIdForModal, modalFilter, form.tanggal, form.id, modal, modalSiap, siklusRangePerWilayah]);

  // ✅ Flag toko yang sedang dipilih di form: apakah SUDAH ada entri kontrol
  // untuk tanggal yang sama (dipakai untuk banner peringatan di modal)
  const tokoSudahDikontrolHariIni = useMemo(() => {
    if (!form.tokoId || !form.tanggal) return false;
    return (db.kontrol||[]).some(k =>
      k.tokoId === form.tokoId && k.tanggal === form.tanggal && !(modal==="edit" && k.id===form.id)
    );
  }, [db.kontrol, form.tokoId, form.tanggal, form.id, modal]);

  // Daftar toko untuk dropdown Penyesuaian Stok (tidak terikat filter wilayah/rute modal kontrol)
  const allTokoOpts = useMemo(() => {
    return tokoScope
      .filter(t => t.status === "Aktif" || t.status === "Baru")
      .map(t => ({ value:t.id, label: `${t.nama}${t.kode?` (${t.kode})`:""}` }));
  }, [tokoScope]);

  // Import Kontrol Bulanan dari Excel
  function importKontrolFromRows(rows) {
    const errors = [];
    let added = 0, skipped = 0;
    const newKontrol = [...(db.kontrol||[])];
    rows.forEach((row, i) => {
      const rowNum = i + 2; // header = baris 1
      const tokoNama = String(row["Toko*"] ?? row["Toko"] ?? "").trim();
      const tanggalRaw = row["Tanggal* (YYYY-MM-DD)"] ?? row["Tanggal"] ?? "";
      if (!tokoNama || !tanggalRaw) { errors.push(`Baris ${rowNum}: Toko & Tanggal wajib diisi`); skipped++; return; }
      const cari = cariTokoImport(db.toko, tokoNama, row["Kode Toko"]);
      if (!cari.toko) {
        const pesan = cari.alasan === "ganda"
          ? `Baris ${rowNum}: Ada ${cari.jumlah} toko bernama \"${tokoNama}\". Isi kolom Kode Toko (kalau kodenya kosong/sama, perbaiki dulu di Master Toko)`
          : cari.alasan === "kode-salah"
            ? `Baris ${rowNum}: Kode Toko tidak cocok dengan toko \"${tokoNama}\"`
            : `Baris ${rowNum}: Toko \"${tokoNama}\" tidak ditemukan di Master Toko`;
        errors.push(pesan); skipped++; return;
      }
      const tokoObj = cari.toko;

      const tanggal = tanggalImport(tanggalRaw);
      if (!tanggal) { errors.push(`Baris ${rowNum}: Format Tanggal tidak valid (\"${tanggalRaw}\")`); skipped++; return; }

      if (isPeriodeTerkunci(db.tutupBuku || [], tanggal)) { errors.push(`Baris ${rowNum}: Periode ${bulanKeyOf(tanggal)} sudah Tutup Buku`); skipped++; return; }

      const payload = { tokoId: tokoObj.id, tanggal, catatanStatus:"", catatan:"" };
      let adaTerjualRow = false;
      produkAktif.forEach(p => {
        const stok = Number(row[`Stok Awal: ${p.nama}`] ?? 0) || 0;
        const terjual = Number(row[`Terjual: ${p.nama}`] ?? 0) || 0;
        const bonus = Number(row[`Bonus: ${p.nama}`] ?? (stok || terjual ? p.bonus : 0) ?? 0) || 0;
        payload[`stok_${p.id}`] = stok;
        payload[`terjual_${p.id}`] = terjual;
        payload[`bonusInput_${p.id}`] = bonus;
        payload[`rusak_${p.id}`] = Math.max(0, Number(row[`Rusak: ${p.nama}`])||0);
        if (terjual > 0) adaTerjualRow = true;
      });

      const statusLabel = String(row["Status Kunjungan"] ?? "").trim();
      if (statusLabel) {
        // Ada status → validasi dan simpan (berlaku baik saat terjual maupun tidak)
        const found = Object.entries(CATATAN_STATUS).find(([,cs]) => cs.label.toLowerCase()===statusLabel.toLowerCase());
        if (!found) { errors.push(`Baris ${rowNum}: Status Kunjungan "${statusLabel}" tidak dikenali`); skipped++; return; }
        payload.catatanStatus = found[0];
        if (payload.catatanStatus === "manual") payload.catatan = String(row["Catatan"] ?? "").trim();
      } else if (!adaTerjualRow) {
        // Tidak ada status DAN tidak ada penjualan → wajib ada status
        errors.push(`Baris ${rowNum}: Status Kunjungan wajib diisi jika tidak ada produk yang terjual`); skipped++; return;
      } else {
        // Ada penjualan, status kosong → oke, Terjual normal (catatanStatus = "")
        payload.catatanStatus = "";
      }

      const [y,m] = tanggal.split("-");
      // ID unik (lihat catatan fix di submit()) — hindari tabrakan dengan data lain
      const uniqueSuffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + rowNum;
      newKontrol.push(entriImport(payload, { id:`${y}-${m}-${payload.tokoId}-${uniqueSuffix}`, createdBy }));
      added++;
    });
    if (added > 0) {
      // Hanya toko yang ada di file import (entri baru ditambahkan di akhir array).
      const tokoIds = newKontrol.slice(-added).map(k=>k.tokoId);
      const newToko = sinkronTokoSetelahImport({ db, produkAktif, kontrol:newKontrol, tokoIds });
      save({ ...db, kontrol:newKontrol, toko:newToko });
    }
    return { added, skipped, errors };
  }

  const selToko = (db.toko||[]).find(t=>t.id===form.tokoId);
  // Hanya produk yang dititipkan di toko ini (plus yang ditambahkan manual) yang diisi.
  const recEdit = modal==="edit" ? (db.kontrol||[]).find(k=>k.id===form.id) : null;
  const produkModal = produkDititip(produkAktif, selToko, recEdit, produkTambahan);
  const produkBelumDititip = selToko ? produkAktif.filter(p=>!produkModal.includes(p)) : [];
  // ✅ Total Revenue & Bonus di header kini ikut menjumlahkan Penjualan Luar
  // Rute yang cocok dengan filter aktif — sebelumnya hanya menghitung entri
  // Kontrol Bulanan, jadi tidak konsisten dengan Rekap yang sudah menyertakan
  // kontribusi luar rute per rute.
  // Semua ringkasan di bawah dihitung SEKALI per perubahan `data`/Luar Rute — bukan di setiap
  // render (sebelumnya ±2 reduce × jumlah produk × seluruh baris hasil, tiap render).
  const { totalRevData, totalBonusData, ringkasanProduk, rusakPerProduk, ringkasanUang } = useMemo(() => ({
    totalRevData: data.reduce((s,k)=>s+k.totalRev,0) + luarRuteDataForSummary.reduce((s,k)=>s+k.totalRev,0),
    totalBonusData: data.reduce((s,k)=>s+k.totalBonus,0) + luarRuteDataForSummary.reduce((s,k)=>s+k.totalBonus,0),
    ringkasanProduk: hitungRingkasanProduk(produkAktif, data, luarRuteDataForSummary),
    // Dulu dijumlahkan langsung di JSX → seluruh baris diolah ulang di SETIAP render (tiap angka diketik).
    rusakPerProduk: Object.fromEntries(produkAktif.map(p => [p.id, data.reduce((a,k)=>a+Number(k[`rusak_${p.id}`]||0),0)])),
    // Ringkasan uang untuk validasi laporan Sales: kontrol toko yang sesuai filter + Penjualan Luar
    // Rute (form-nya tidak punya kolom setoran/tagihan lama, jadi dianggap diterima penuh = nilai
    // penjualan, tanpa piutang). Sama dengan kartu di Tab Rekap.
    // `produkAktif` dikirim agar piutang produk rusak (ditanggung toko/sales) ikut terhitung di
    // "Piutang Baru" — sama dengan yang tercatat di Neraca Keuangan → Hutang/Piutang.
    ringkasanUang: ringkasanUangKontrol([...data, ...luarRuteDataForSummary], produkAktif),
  }), [data, luarRuteDataForSummary, produkAktif]);
  // Ringkasan uang untuk validasi laporan Sales: kontrol toko yang sesuai filter + Penjualan Luar
  // Rute (form-nya tidak punya kolom setoran/tagihan lama, jadi dianggap diterima penuh = nilai
  // penjualan, tanpa piutang). Sama dengan kartu di Tab Rekap. Luar Rute otomatis tidak ikut
  // (luarRuteDataForSummary kosong) kalau filter Sales/status/jumlah/kunjungan berulang aktif,
  // karena penjualan Luar Rute tidak punya data itu — selaras dengan Total Revenue di header.
  const catatanSt = form.catatanStatus||"";

  submitRef.current = submit;
  submitLuarRef.current = submitLuarRute;
  const lokasiById = new Map((db.lokasiKunjungan||[]).map(l => [l.id, l]));
  const cols = [
    { key:"id",           label:"ID",         render:v=><code style={{ fontSize:10 }}>{v}</code> },
    { key:"tokoNama",     label:"Toko",       render:(v,row)=>{
      const tkObj = (db.toko||[]).find(t=>t.id===row.tokoId);
      const stMap = { "Aktif": { Icon:Icon.checkCircle, color:T.green }, "Baru": { Icon:Icon.package, color:T.blue }, "Non-Aktif": { Icon:Icon.closeCircle, color:T.red } };
      const st = tkObj ? (stMap[tkObj.status]||stMap["Aktif"]) : null;
      return (
        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
          <b>{v}</b>
          {st && tkObj && (
            <span
              title={isSalesRestricted ? `Status toko: ${tkObj.status}` : `Status toko: ${tkObj.status} — klik untuk edit`}
              onClick={isSalesRestricted ? undefined : (e=>{ e.stopPropagation(); openEditStatusModal(tkObj); })}
              style={{ cursor:isSalesRestricted ? "default" : "pointer", fontSize:10, background:st.color+"22", color:st.color,
                border:`1px solid ${st.color}44`, borderRadius:99, padding:"1px 7px", fontWeight:700, lineHeight:1.6,
                userSelect:"none", flexShrink:0, display:"inline-flex", alignItems:"center", gap:3 }}
            ><st.Icon size={10} strokeWidth={2.5} /> {tkObj.status}</span>
          )}
        </div>
      );
    }},
    { key:"wa",           label:"WhatsApp",   render:(_,row)=> bolehKirimWa(row)
      ? <Btn variant="secondary" size="sm" icon={Icon.note} onClick={()=>setKirimWa({ id:row.id })}>Kirim</Btn>
      : <span style={{ color:T.gray400 }}>-</span> },
    // Foto kunjungan (thumbnail kecil, ketuk untuk layar penuh). Kosong bila kontrol tak punya foto.
    ...(fotoAktif() ? [{ key:"foto", label:"Foto", render:(_,row)=>
      SLOT_KEYS.some(sl=>row[fieldFoto(sl)])
        ? <FotoKunjunganGaleri rec={row} ukuran={48} bisaLepas={!isSalesRestricted} onLepas={lepasFotoKontrol} />
        : <span style={{ color:T.gray400 }}>-</span> }] : []),
    { key:"wilayahNama",  label:"Wilayah",    render:v=><Badge color={T.green}>{v}</Badge> },
    { key:"ruteNama",     label:"Rute",       render:v=><Badge color={T.teal}>{v}</Badge> },
    { key:"tanggal",      label:"Tanggal" },
    ...(isManajer ? [{ key:"lokasi", label:"Lokasi", render:(_,row)=>{
      const l = lokasiById.get(row.id);
      return l ? <a href={urlPeta(l)} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}>Peta (±{l.akurasi} m)</a>
        : <span style={{ color:T.gray400 }}>-</span>;
    } }] : []),
    ...produkAktif.flatMap(p=>[
      { key:`stok_${p.id}`,        label:`Stok ${p.id}`, render:v=>fmtDash(v) },
      { key:`terjual_${p.id}`,     label:`Jual ${p.id}`, render:v=>fmtDash(v) },
      { key:`bonusInput_${p.id}`,  label:`Bonus ${p.id} (pcs)`, render:(v,row)=>Number(v)>0 ? <span style={{ color:T.gold }}>{v} pcs</span> : "-" },
      { key:`rusak_${p.id}`, label:`Rusak ${p.id}`, render:v=>fmtDash(v) },
    ]),
    { key:"totalRev",    label:"Revenue",    render:v=>Number(v)>0 ? <b style={{ color:T.green }}>{fmtRp(v)}</b> : "-" },
    { key:"totalBonus",  label:"Ttl Bonus",  render:v=>Number(v)>0 ? <b style={{ color:T.gold }}>{fmt(v)} pcs</b> : "-" },
    { key:"catatanStatus",label:"Status",    render:(v,row)=>{
      const approvalBadge = row.status==="menunggu"
        ? <Badge color={T.gold} bg="#FFFBEB"><Icon.refresh size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Menunggu Persetujuan</Badge>
        : row.status==="ditolak"
        ? <Badge color={T.red} bg={T.redLt}><Icon.closeCircle size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Stok Awal Ditolak</Badge>
        : null;
      if(!v) return <span style={{ display:"inline-flex", flexDirection:"column", gap:2 }}>{approvalBadge}<Badge color={T.green}><Icon.checkCircle size={10} strokeWidth={2.5} style={{verticalAlign:"-1px", marginRight:2}}/>Terjual</Badge></span>;
      const s=CATATAN_STATUS[v]||CATATAN_STATUS.manual;
      return <span title={row.catatan||""} style={{ display:"inline-flex", flexDirection:"column", gap:2 }}>{approvalBadge}<span style={{display:"inline-flex", alignItems:"center", gap:4}}><Badge color={s.color} bg={s.bg}>{s.label}</Badge>{row.catatan && <Icon.note size={11} strokeWidth={2} style={{ color:s.color, opacity:.7 }} />}</span></span>;
    } },
    { key:"catatan",     label:"Catatan" },
  ];

  const modalKirimWa = () => {
    if (!kirimWa) return null;
    if (kirimWa.luar) {
      const rec = (db.penjualanLuar||[]).find(r => r.id === kirimWa.id);
      if (!rec) return null;
      const teksLuar = teksWaLuar(rec, produkAktif, { wilayahNama: wilayahByIdKontrol.get(rec.wilayahId)?.nama, ruteNama: ruteByIdKontrol.get(rec.ruteId)?.nama });
      return <KirimWaKontrol key={rec.id} rec={rec} teks={teksLuar} jumlahDiharapkan={kirimWa.jumlahFoto||0} onClose={()=>setKirimWa(null)} />;
    }
    const row = enriched.find(k => k.id === kirimWa.id);
    if (!bolehKirimWa(row)) return null;
    const teks = teksWaKontrol(row, produkAktif, { statusLabel: row.catatanStatus ? (CATATAN_STATUS[row.catatanStatus]?.label || row.catatanStatus) : "Terjual" });
    return <KirimWaKontrol key={row.id} rec={row} teks={teks} jumlahDiharapkan={kirimWa.jumlahFoto||0} onClose={()=>setKirimWa(null)} />;
  };

  return (
    <div>
      {modalKirimWa()}
      {waMassal && <KirimWaMassal bagian={waMassal.bagian} foto={waMassal.foto} onClose={()=>setWaMassal(null)} />}
      {/* ✅ Ringkasan Penyesuaian Stok yang menunggu persetujuan (Admin/Manajer
          saja) — dulu cuma banner teks tanpa kejelasan toko mana yang
          mengajukan (harus buka toko satu-satu untuk ketahuan). Sekarang ada
          tombol "Tinjau Pengajuan" yang langsung membuka daftar toko + detail
          produk yang diajukan, sama seperti pola "Pengajuan Hapus Kontrol" di
          bawah. Auto-approve 24 jam tetap jalan sendiri di background. */}
      {!isSalesRestricted && (() => {
        const pending = (db.penyesuaian||[]).filter(pz=>pz.status==="menunggu" && pz.sumber!==SUMBER_STOK_AWAL_TOKO);
        if (pending.length === 0) return null;
        return (
          <div data-pengajuan-sales="true" style={{ background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:12,
            padding:"10px 16px", marginBottom:14, fontSize:13, color:"#92400E",
            display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
            <span><Icon.hourglass size={14} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Ada <b>{pending.length} pengajuan Penyesuaian Stok</b> dari Sales yang menunggu persetujuan
            (otomatis disetujui dalam 24 jam kalau tidak ditinjau).</span>
            <Btn variant="secondary" size="sm" onClick={()=>setPenyesuaianPanelOpen(true)}>Tinjau Pengajuan</Btn>
          </div>
        );
      })()}
      {penyesuaianPanelOpen && (() => {
        const pending = (db.penyesuaian||[]).filter(pz=>pz.status==="menunggu" && pz.sumber!==SUMBER_STOK_AWAL_TOKO)
          .sort((a,b)=>(b.id||"").localeCompare(a.id||""));
        return (
          <Modal title={<><Icon.wrench size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Pengajuan Penyesuaian Stok</>} onClose={()=>setPenyesuaianPanelOpen(false)} width={640}>
            {pending.length === 0 ? (
              <div style={{ padding:"20px 0", textAlign:"center", color:T.gray400, fontSize:13 }}>Tidak ada pengajuan yang menunggu.</div>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                {pending.map(pz => {
                  const tk = (db.toko||[]).find(t=>t.id===pz.tokoId);
                  const detailProduk = produkAktif.filter(p=>Number(pz[`jumlah_${p.id}`]||0)>0)
                    .map(p=>`${p.nama}: ${pz[`jumlah_${p.id}`]}`).join(" · ");
                  return (
                    <div key={pz.id} style={{ border:`1px solid ${T.gray200}`, borderRadius:12, padding:"10px 14px" }}>
                      <div style={{ display:"flex", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
                        <div>
                          <div style={{ fontWeight:700 }}>{tk?.nama || "(toko tidak diketahui)"}</div>
                          <div style={{ fontSize:12, color:T.gray500 }}>
                            {pz.jenis==="Tambah"?"Tambah":pz.jenis==="Kurang"?"Kurang":"Tarik Sebagian"} · {pz.tanggal}
                          </div>
                        </div>
                        <div style={{ display:"flex", gap:6 }}>
                          <Btn variant="primary" size="sm" icon={Icon.checkCircle} onClick={()=>setujuiPenyesuaian(pz)}>Setujui</Btn>
                          <Btn variant="secondary" size="sm" icon={Icon.closeCircle} onClick={()=>tolakPenyesuaian(pz)}>Tolak</Btn>
                        </div>
                      </div>
                      {detailProduk && (
                        <div style={{ fontSize:12, color:T.gray600, marginTop:6 }}>{detailProduk}</div>
                      )}
                      {pz.catatan && (
                        <div style={{ fontSize:12, color:"#92400E", background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:10, padding:"4px 8px", marginTop:6 }}>
                          Catatan: {pz.catatan}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Modal>
        );
      })()}
      {/* ✅ Ringkasan pengajuan "Stok Awal" lewat Tambah/Edit Kontrol dari Sales
          — disamakan persis dengan panel Penyesuaian Stok di atas, supaya
          kedua tombol ("Penyesuaian Stok" & "Tambah Kontrol") konsisten:
          sama-sama menunggu persetujuan, sama-sama jelas toko mana yang
          diajukan, sama-sama auto-approve 24 jam. */}
      {!isSalesRestricted && (() => {
        const pending = (db.kontrol||[]).filter(k=>k.status==="menunggu");
        if (pending.length === 0) return null;
        return (
          <div data-pengajuan-sales="true" style={{ background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:12,
            padding:"10px 16px", marginBottom:14, fontSize:13, color:"#92400E",
            display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
            <span><Icon.hourglass size={14} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Ada <b>{pending.length} pengajuan Kontrol Bulanan</b> dari Sales yang menunggu persetujuan
            (otomatis disetujui dalam 24 jam kalau tidak ditinjau).
            {(() => {
              const adaRusak = pending.filter(k => (db.produk||[]).some(p => Number(k[`rusak_${p.id}`]) > 0)).length;
              const rusakBayar = pending.filter(k => rusakButuhTinjauan(k, db.produk||[])).length;
              if (!adaRusak) return null;
              return <> <b style={{ color:"#B91C1C" }}>{adaRusak}{" di antaranya memuat produk rusak"}</b>{rusakBayar ? (" ("+rusakBayar+" diajukan dibayar, wajib ditinjau manual)") : ""}.</>;
            })()}</span>
            <Btn variant="secondary" size="sm" onClick={()=>setKontrolPanelOpen(true)}>Tinjau Pengajuan</Btn>
          </div>
        );
      })()}
      {kontrolPanelOpen && (() => {
        const pending = (db.kontrol||[]).filter(k=>k.status==="menunggu")
          .sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
        const fmtWaktu = (ts) => ts
          ? new Date(ts).toLocaleString("id-ID", { day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit" })
          : "-";
        const sisaWaktu = (ts) => {
          if (!ts) return null;
          const ms = ts - Date.now();
          if (ms <= 0) return "segera disetujui otomatis";
          const j = Math.floor(ms/3600000), m = Math.floor((ms%3600000)/60000);
          return `${j} jam ${m} menit lagi`;
        };
        const tglLokal = (ts) => {
          if (!ts) return "";
          const d = new Date(ts);
          return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
        };
        const chip = (label, bg, color, border) => (
          <span style={{ fontSize:11, fontWeight:700, background:bg, color, border:`1px solid ${border}`,
            borderRadius:99, padding:"2px 8px", whiteSpace:"nowrap" }}>{label}</span>
        );
        return (
          <Modal title={<><Icon.kontrol size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Pengajuan Kontrol Bulanan ({pending.length})</>} onClose={()=>setKontrolPanelOpen(false)} width={760}>
            {pending.length === 0 ? (
              <div style={{ padding:"20px 0", textAlign:"center", color:T.gray400, fontSize:13 }}>Tidak ada pengajuan yang menunggu.</div>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                {pending.map(k => {
                  const tk = tokoByIdKontrol.get(k.tokoId);
                  const rt = ruteByIdKontrol.get(tk?.ruteId);
                  const wl = wilayahByIdKontrol.get(rt?.wilayahId);
                  const pengaju = (db.pengguna||[]).find(u => u.email && k.createdBy && u.email.toLowerCase() === String(k.createdBy).toLowerCase());
                  const st = CATATAN_STATUS[k.catatanStatus];

                  // Baris per produk. Produk yang semua angkanya nol (dan tidak
                  // ditarik) disembunyikan supaya kartu tidak penuh baris kosong.
                  const semuaBaris = produkAktif.map(p => {
                    const stok = Number(k[`stok_${p.id}`]||0);
                    const jual = Number(k[`terjual_${p.id}`]||0);
                    const bonus = Number(k[`bonusInput_${p.id}`]||0);
                    const rusak = Number(k[`rusak_${p.id}`]||0);
                    const ditarik = !!k[`ditarik_${p.id}`];
                    const stokSistem = Number(tk?.[`stok_${p.id}`]||0);
                    return { p, stok, jual, bonus, rusak, ditarik, stokSistem, rev: jual*(p.harga||0) };
                  });
                  const baris = semuaBaris.filter(r => r.stok>0 || r.jual>0 || r.bonus>0 || r.rusak>0 || r.ditarik || r.stokSistem>0);
                  const totalJual = semuaBaris.reduce((a,r)=>a+r.jual,0);
                  const totalBonus = semuaBaris.reduce((a,r)=>a+r.bonus,0);
                  const totalRev = semuaBaris.reduce((a,r)=>a+r.rev,0);
                  const pcsRusakK = semuaBaris.reduce((a,r)=>a+r.rusak,0);
                  const nilaiRusakK = semuaBaris.reduce((a,r)=>a+r.rusak*(r.p.harga||0),0);
                  const jenisRusakK = tanggunganRusak(k);

                  // Setoran — rumus sama dengan syncPiutangSetoran (piutang
                  // baru tercatat saat pengajuan ini DISETUJUI).
                  const nominalIsi = k.nominalDisetor==="" || k.nominalDisetor==null ? null : (Number(k.nominalDisetor)||0);
                  const kurangSetor = nominalIsi==null ? 0 : Math.max(0, totalRev - nominalIsi);

                  // Hal yang patut dicek peninjau sebelum menyetujui.
                  const peringatan = [];
                  const bedaStok = baris.filter(r => !r.ditarik && r.stok !== r.stokSistem);
                  if (bedaStok.length) peringatan.push(`Stok awal berbeda dari stok sistem: ${bedaStok.map(r=>r.p.nama).join(", ")}`);
                  if (k.createdAt && tglLokal(k.createdAt) !== k.tanggal) peringatan.push(`Tanggal kontrol (${k.tanggal}) berbeda dari tanggal pengajuan (${tglLokal(k.createdAt)})`);
                  const kembar = (db.kontrol||[]).some(x => x.id!==k.id && x.tokoId===k.tokoId && x.tanggal===k.tanggal && x.status!=="ditolak");
                  if (kembar) peringatan.push("Toko ini sudah punya kontrol lain di tanggal yang sama");
                  if (kurangSetor > 0) peringatan.push(`Setoran kurang ${fmtRp(kurangSetor)} — piutang toko akan tercatat otomatis saat disetujui`);
                  if (nominalIsi == null && totalRev > 0) peringatan.push("Ada penjualan tapi nominal setoran belum diisi");
                  if (pcsRusakK > 0) peringatan.push(jenisRusakK === "tidak"
                    ? `Ada produk rusak ${pcsRusakK} pcs (${fmtRp(nilaiRusakK)}), tidak dibayar`
                    : `Produk rusak ${pcsRusakK} pcs (${fmtRp(nilaiRusakK)}) diajukan ${TANGGUNGAN_RUSAK[jenisRusakK].label.toLowerCase()} — piutang dan jurnal baru tercatat saat disetujui; tidak disetujui otomatis`);

                  return (
                    <div key={k.id} style={{ border:`1px solid ${peringatan.length ? "#FDE68A" : T.gray200}`, borderRadius:14, padding:"12px 14px", background:"#fff" }}>
                      {/* Kepala: identitas toko + tombol keputusan */}
                      <div style={{ display:"flex", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
                        <div style={{ minWidth:0, flex:"1 1 260px" }}>
                          <div style={{ fontWeight:800, fontSize:14, color:T.gray800 }}>{tk?.nama || "(toko tidak diketahui)"}</div>
                          <div style={{ fontSize:12, color:T.gray600, marginTop:2 }}>
                            {[k.tokoId, rt?.nama, wl?.nama].filter(Boolean).join(" · ")}
                          </div>
                          <div style={{ fontSize:12, color:T.gray600, marginTop:2 }}>
                            Tanggal kontrol: <b style={{ color:T.gray800 }}>{k.tanggal}</b>
                          </div>
                        </div>
                        <div style={{ display:"flex", gap:6, alignItems:"flex-start" }}>
                          <Btn variant="primary" size="sm" icon={Icon.checkCircle} onClick={()=>setujuiKontrolPengajuan(k.id)}>Setujui</Btn>
                          <Btn variant="secondary" size="sm" icon={Icon.closeCircle} onClick={()=>tolakKontrolPengajuan(k.id)}>Tolak</Btn>
                        </div>
                      </div>

                      {/* Status kunjungan + info pengaju */}
                      <div style={{ display:"flex", flexWrap:"wrap", gap:6, alignItems:"center", marginTop:8 }}>
                        {st
                          ? chip(st.label, st.bg, st.color, st.border)
                          : chip(totalJual>0 ? "Terjual" : "Belum ada penjualan", totalJual>0 ? "#DCFCE7" : "#F3F4F6", totalJual>0 ? "#15803D" : "#6B7280", totalJual>0 ? "#86EFAC" : "#E5E7EB")}
                        {baris.some(r=>r.ditarik) && chip("Ada produk ditarik", "#FEE2E2", "#DC2626", "#FCA5A5")}
                        {pcsRusakK > 0 && chip(`Produk rusak ${pcsRusakK} pcs · ${fmtRp(nilaiRusakK)}${jenisRusakK === "tidak" ? "" : " · " + TANGGUNGAN_RUSAK[jenisRusakK].label}`, "#FEE2E2", "#B91C1C", "#FCA5A5")}
                        <span style={{ fontSize:11, color:T.gray600 }}>
                          Diajukan oleh <b>{pengaju?.nama || k.createdBy || "-"}</b> · {fmtWaktu(k.createdAt)}
                          {k.autoApproveAt && !rusakButuhTinjauan(k, produkAktif) ? <> · otomatis disetujui {sisaWaktu(k.autoApproveAt)}</> : null}
                        </span>
                      </div>

                      {/* Hal yang perlu dicek */}
                      {peringatan.length > 0 && (
                        <div style={{ marginTop:8, background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:10, padding:"6px 10px", fontSize:12, color:"#92400E" }}>
                          <b>Perlu dicek:</b>
                          {peringatan.map((t,i)=><div key={i}>• {t}</div>)}
                        </div>
                      )}

                      {/* Tabel produk */}
                      {baris.length > 0 && (
                        <div style={{ overflowX:"auto", marginTop:10 }}>
                          <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12, minWidth:460 }}>
                            <thead>
                              <tr style={{ background:T.gray50, color:T.gray600, textAlign:"right" }}>
                                <th style={{ textAlign:"left", padding:"6px 8px" }}>Produk</th>
                                <th style={{ padding:"6px 8px" }}>Stok sistem</th>
                                <th style={{ padding:"6px 8px" }}>Stok awal</th>
                                <th style={{ padding:"6px 8px" }}>Terjual</th>
                                <th style={{ padding:"6px 8px" }}>Bonus</th>
                                <th style={{ padding:"6px 8px" }}>Rusak</th>
                                <th style={{ padding:"6px 8px" }}>Revenue</th>
                              </tr>
                            </thead>
                            <tbody>
                              {baris.map(r => {
                                const beda = !r.ditarik && r.stok !== r.stokSistem;
                                return (
                                  <tr key={r.p.id} style={{ borderTop:`1px solid ${T.gray100}`, textAlign:"right" }}>
                                    <td style={{ textAlign:"left", padding:"6px 8px", fontWeight:700, color:T.gray800 }}>
                                      {r.p.nama}{r.ditarik && <span style={{ marginLeft:6, fontSize:10, color:"#DC2626", fontWeight:700 }}>DITARIK</span>}
                                    </td>
                                    <td style={{ padding:"6px 8px", color:T.gray600 }}>{fmt(r.stokSistem)}</td>
                                    <td style={{ padding:"6px 8px", fontWeight:700, color: beda ? "#B45309" : T.gray800, background: beda ? "#FFFBEB" : "transparent" }}>{fmt(r.stok)}</td>
                                    <td style={{ padding:"6px 8px", fontWeight:700, color: r.jual>0 ? "#15803D" : T.gray400 }}>{fmt(r.jual)}</td>
                                    <td style={{ padding:"6px 8px", color: r.bonus>0 ? T.gold : T.gray400 }}>{fmt(r.bonus)}</td>
                                    <td style={{ padding:"6px 8px" }}>{fmt(r.rusak)}</td>
                                    <td style={{ padding:"6px 8px" }}>{fmtRp(r.rev)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot>
                              <tr style={{ borderTop:`2px solid ${T.gray200}`, textAlign:"right", fontWeight:800 }}>
                                <td style={{ textAlign:"left", padding:"6px 8px" }} colSpan={3}>Total</td>
                                <td style={{ padding:"6px 8px" }}>{fmt(totalJual)}</td>
                                <td style={{ padding:"6px 8px" }}>{fmt(totalBonus)}</td>
                                <td style={{ padding:"6px 8px" }}>{fmt(baris.reduce((a,r)=>a+r.rusak,0))}</td>
                                <td style={{ padding:"6px 8px" }}>{fmtRp(totalRev)}</td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      )}

                      {/* Setoran & catatan */}
                      <div style={{ display:"flex", flexWrap:"wrap", gap:14, marginTop:10, fontSize:12, color:T.gray600 }}>
                        <div>Setoran: <b style={{ color: kurangSetor>0 ? "#DC2626" : T.gray800 }}>{nominalIsi==null ? "belum diisi" : fmtRp(nominalIsi)}</b>
                          {nominalIsi!=null && totalRev>0 && <> dari estimasi {fmtRp(totalRev)}</>}</div>
                        {k.keteranganSetoran && <div>Ket. setoran: {k.keteranganSetoran}</div>}
                        {k.salesPelapor && <div>Sales pelapor: {k.salesPelapor}</div>}
                        {Number(k.tagihanLama) > 0 && <div>Tagihan lama diterima: {fmtRp(Number(k.tagihanLama))}</div>}
                      </div>
                      {k.catatan && (
                        <div style={{ fontSize:12, color:"#92400E", background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:10, padding:"4px 8px", marginTop:8 }}>
                          Catatan sales: {k.catatan}
                        </div>
                      )}
                      <FotoKunjunganGaleri rec={k} bisaLepas={!isSalesRestricted} onLepas={lepasFotoKontrol} />
                    </div>
                  );
                })}
              </div>
            )}
          </Modal>
        );
      })()}
      {/* ✅ Ringkasan pengajuan Tarik/Non-Aktifkan Toko dari Sales — dulu
          fitur ini diblokir total untuk Sales, sekarang disamakan dengan dua
          alur di atas: Sales boleh mengajukan, Admin/Manajer menyetujui/
          menolak (atau otomatis lewat 24 jam), dan toko mana saja yang
          diajukan langsung terlihat jelas di sini. */}
      {!isSalesRestricted && (() => {
        const pending = (db.penarikanToko||[]).filter(pk=>pk.status==="menunggu");
        if (pending.length === 0) return null;
        return (
          <div data-pengajuan-sales="true" style={{ background:"#FEF2F2", border:"1px solid #FCA5A5", borderRadius:12,
            padding:"10px 16px", marginBottom:14, fontSize:13, color:"#991B1B",
            display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
            <span><Icon.ban size={14} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Ada <b>{pending.length} pengajuan Tarik/Non-Aktifkan Toko</b> dari Sales yang menunggu persetujuan
            (otomatis disetujui dalam 24 jam kalau tidak ditinjau).</span>
            <Btn variant="danger" size="sm" onClick={()=>setPenarikanTokoPanelOpen(true)}>Tinjau Pengajuan</Btn>
          </div>
        );
      })()}
      {penarikanTokoPanelOpen && (() => {
        const pending = (db.penarikanToko||[]).filter(pk=>pk.status==="menunggu")
          .sort((a,b)=>(b.id||"").localeCompare(a.id||""));
        return (
          <Modal title={<><Icon.toko size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Pengajuan Tarik/Non-Aktifkan Toko</>} onClose={()=>setPenarikanTokoPanelOpen(false)} width={640}>
            {pending.length === 0 ? (
              <div style={{ padding:"20px 0", textAlign:"center", color:T.gray400, fontSize:13 }}>Tidak ada pengajuan yang menunggu.</div>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                {pending.map(pk => {
                  const tk = (db.toko||[]).find(t=>t.id===pk.tokoId);
                  const detailStok = produkAktif.map(p=>`${p.nama}: sisa ${Number(pk[`stokAkhir_${p.id}`]||0)}`).join(" · ");
                  return (
                    <div key={pk.id} style={{ border:`1px solid ${T.gray200}`, borderRadius:12, padding:"10px 14px" }}>
                      <div style={{ display:"flex", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
                        <div>
                          <div style={{ fontWeight:700 }}>{tk?.nama || "(toko tidak diketahui)"}</div>
                          <div style={{ fontSize:12, color:T.gray500 }}>Tanggal penarikan: {pk.tanggal}</div>
                        </div>
                        <div style={{ display:"flex", gap:6 }}>
                          <Btn variant="primary" size="sm" icon={Icon.checkCircle} onClick={()=>setujuiPenarikanToko(pk.id)}>Setujui</Btn>
                          <Btn variant="secondary" size="sm" icon={Icon.closeCircle} onClick={()=>tolakPenarikanToko(pk.id)}>Tolak</Btn>
                        </div>
                      </div>
                      <div style={{ fontSize:12, color:T.gray600, marginTop:6 }}>{detailStok}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </Modal>
        );
      })()}
      {/* ✅ Ringkasan pengajuan HAPUS catatan Kontrol lama (Admin/Manajer saja).
          Beda dengan Penyesuaian Stok: TIDAK ada auto-approve 24 jam — sengaja,
          karena menghapus catatan kunjungan/penjualan yang sudah dipakai Rekap
          Siklus & Bagi Hasil lebih berisiko daripada penyesuaian stok biasa.
          Harus ditinjau manual oleh Admin/Manajer. */}
      {!isSalesRestricted && (() => {
        const pendingHapus = (db.kontrol||[]).filter(k=>k.hapusStatus==="menunggu");
        if (pendingHapus.length === 0) return null;
        return (
          <div data-pengajuan-sales="true" style={{ background:"#FEF2F2", border:"1px solid #FCA5A5", borderRadius:12,
            padding:"10px 16px", marginBottom:14, fontSize:13, color:"#991B1B",
            display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
            <span><Icon.delete size={14} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Ada <b>{pendingHapus.length} pengajuan hapus catatan Kontrol lama</b> dari Sales yang menunggu persetujuan.</span>
            <Btn variant="danger" size="sm" onClick={()=>setHapusKontrolPanelOpen(true)}>Tinjau Pengajuan</Btn>
          </div>
        );
      })()}
      {hapusKontrolPanelOpen && (() => {
        const pendingHapus = (db.kontrol||[]).filter(k=>k.hapusStatus==="menunggu")
          .sort((a,b)=>(b.hapusDiajukanAt||0)-(a.hapusDiajukanAt||0));
        return (
          <Modal title={<><Icon.delete size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Pengajuan Hapus Catatan Kontrol</>} onClose={()=>setHapusKontrolPanelOpen(false)} width={640}>
            {pendingHapus.length === 0 ? (
              <div style={{ padding:"20px 0", textAlign:"center", color:T.gray400, fontSize:13 }}>Tidak ada pengajuan yang menunggu.</div>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                {pendingHapus.map(k => {
                  const tk = (db.toko||[]).find(t=>t.id===k.tokoId);
                  return (
                    <div key={k.id} style={{ border:`1px solid ${T.gray200}`, borderRadius:12, padding:"10px 14px" }}>
                      <div style={{ display:"flex", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
                        <div>
                          <div style={{ fontWeight:700 }}>{tk?.nama || "(toko tidak diketahui)"}</div>
                          <div style={{ fontSize:12, color:T.gray500 }}>Tanggal kontrol: {k.tanggal}</div>
                        </div>
                        <div style={{ display:"flex", gap:6 }}>
                          <Btn variant="primary" size="sm" icon={Icon.checkCircle} onClick={()=>setujuiHapusKontrol(k.id)}>Setujui Hapus</Btn>
                          <Btn variant="secondary" size="sm" icon={Icon.closeCircle} onClick={()=>tolakHapusKontrol(k.id)}>Tolak</Btn>
                        </div>
                      </div>
                      <div style={{ fontSize:12, color:"#92400E", background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:10, padding:"4px 8px", marginTop:6 }}>
                        Alasan: {k.hapusDiajukanOleh || "(tidak diisi)"}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Modal>
        );
      })()}
      {/* Fix: ConfirmDelete global untuk view monthly & tabel */}
      {deleteTarget && (
        <ConfirmDelete
          label={<span style={{ whiteSpace:"pre-line" }}>{"Data kontrol ini akan dihapus permanen." + (peringatanHapusKontrolTerakhir(deleteTarget) ? "\n\n" + peringatanHapusKontrolTerakhir(deleteTarget).replace(/\n\nLanjutkan hapus\?$/, "") : "")}</span>}
          onConfirm={() => {
            const recTerdampak = (db.kontrol||[]).find(k=>k.id===deleteTarget);
            if (recTerdampak && cekTutupBuku(recTerdampak.tanggal)) { setDeleteTarget(null); return; }
            const tokoIdTerdampak = recTerdampak?.tokoId;
            if (recTerdampak) kembalikanTagihanLama(recTerdampak);
            voidJurnalSumber("kontrol", deleteTarget, "Kontrol dihapus");
            deleteRecord("kontrol", deleteTarget);
            if (tokoIdTerdampak) {
              const remaining = (db.kontrol||[]).filter(k => k.id !== deleteTarget);
              recalcTokoStok(tokoIdTerdampak, remaining, undefined, true);
            }
            setDeleteTarget(null);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* Modal Konfirmasi Penarikan / Non-Aktifkan Toko dari Kontrol */}
      {tokoStatusModal && (
        <Modal title={<><Icon.toko size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Tarik / Non-Aktifkan Toko</>} onClose={() => { setTokoStatusModal(null); setStokPenarikan({}); }} width={520}>
          <div style={{ background:"#FEF2F2", border:"1px solid #FCA5A5", borderRadius:12, padding:"12px 16px", marginBottom:16 }}>
            <div style={{ fontSize:14, fontWeight:700, color:"#DC2626", marginBottom:4, display:"flex", alignItems:"center", gap:6 }}><Icon.warning size={15} strokeWidth={2}/> Toko akan ditarik / dinonaktifkan</div>
            <div style={{ fontSize:13, color:"#6B7280", lineHeight:1.6 }}>
              Toko <b>{tokoStatusModal.toko.nama}</b> akan diubah statusnya menjadi <b>Non-Aktif</b>.<br/>
              Toko ini <b>tidak akan muncul</b> di dropdown kontrol bulan berikutnya.<br/>
              Untuk mengaktifkan kembali, buka tab <b>Toko</b> dan edit status toko tersebut.
            </div>
          </div>
          <div style={{ marginBottom:16 }}>
            <div style={{ fontSize:13, fontWeight:700, color:"#1F2937", marginBottom:6, display:"flex", alignItems:"center", gap:6 }}><Icon.calendar size={14} strokeWidth={2}/> Tanggal Penarikan</div>
            <div style={{ fontSize:12, color:"#6B7280", marginBottom:8 }}>
              Tanggal PASTI toko ini ditarik/dinonaktifkan di lapangan — boleh digeser mundur kalau baru dicatat belakangan. Dipakai untuk riwayat status toko di Rekap Siklus Wilayah.
            </div>
            <input type="date" value={tanggalPenarikan} onChange={e=>setTanggalPenarikan(e.target.value)}
              style={{ padding:"7px 10px", border:"1.5px solid #E5E7EB", borderRadius:10, fontSize:13, fontFamily:"inherit" }} />
          </div>
          <div style={{ marginBottom:16 }}>
            <div style={{ fontSize:13, fontWeight:700, color:"#1F2937", marginBottom:6, display:"flex", alignItems:"center", gap:6 }}><Icon.package size={14} strokeWidth={2}/> Stok Produk Saat Penarikan</div>
            <div style={{ fontSize:12, color:"#6B7280", marginBottom:10, lineHeight:1.5 }}>
              Isi stok produk yang dikembalikan ke gudang saat toko ini ditarik. Stok ini akan disimpan ke master toko sebagai referensi.<br/>
              <span style={{ color:"#D97706", fontWeight:600 }}>Isi 0 jika semua stok sudah habis terjual atau tidak ada yang dikembalikan.</span>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(180px,1fr))", gap:10 }}>
              {produkAktif.map(p => (
                <div key={p.id} style={{ background:"#F9FAFB", border:"1.5px solid #E5E7EB", borderRadius:12, padding:12 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:"#1F2937", marginBottom:8 }}>{p.nama}</div>
                  <div style={{ fontSize:11, color:"#9CA3AF", marginBottom:4 }}>Stok dikembalikan (pcs)</div>
                  <input
                    type="number" min={0}
                    value={stokPenarikan[p.id] || 0}
                    onChange={e => setStokPenarikan(prev => ({ ...prev, [p.id]: e.target.value }))}
                    style={{ width:"100%", padding:"7px 10px", border:"1.5px solid #E5E7EB",
                      borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div style={{ background:"#EFF6FF", border:"1px solid #BFDBFE", borderRadius:10, padding:"10px 14px", marginBottom:16, fontSize:12 }}>
            <Icon.idea size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> Data kontrol yang sudah ada untuk toko ini <b>tidak akan dihapus</b> — status toko diubah menjadi Non-Aktif, stok diperbarui, dan ceklis "Produk yang Dijual" di Master Toko ikut <b>dikosongkan</b> (karena toko ini sudah tidak menjual produk apapun).
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
            <Btn variant="secondary" onClick={() => { setTokoStatusModal(null); setStokPenarikan({}); }}>Batal</Btn>
            <Btn variant="danger" onClick={konfirmasiNonaktifkanToko} icon={Icon.closeCircle}>Nonaktifkan Toko & Perbarui Stok</Btn>
          </div>
        </Modal>
      )}

      {/* ✅ BARU: Modal Edit Status Toko — terintegrasi dengan master toko */}
      {editStatusModal && (() => {
        const { toko } = editStatusModal;
        const STATUS_OPTS = [
          { value: "Aktif",     label: "Aktif",      icon: Icon.checkCircle, desc: "Toko aktif & muncul di dropdown kontrol.", color: T.green,  bg: T.greenLt,  border: T.green+"44" },
          { value: "Baru",      label: "Baru",       icon: Icon.package, desc: "Toko baru, akan muncul di kontrol & ditandai BARU.", color: T.blue,   bg: T.blueLt,   border: "#93C5FD" },
          { value: "Non-Aktif", label: "Non-Aktif",  icon: Icon.closeCircle, desc: "Toko tidak aktif, tersembunyi dari dropdown kontrol.", color: T.red,    bg: T.redLt,    border: "#FCA5A5" },
        ];
        const currentOpt = STATUS_OPTS.find(o => o.value === toko.status) || STATUS_OPTS[0];
        const selectedOpt = STATUS_OPTS.find(o => o.value === editStatusValue) || null;
        const changed = editStatusValue && editStatusValue !== toko.status;
        return (
          <Modal title={<><Icon.tag size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Edit Status Toko</>} onClose={() => { setEditStatusModal(null); setEditStatusValue(""); setEditStatusCatatan(""); }} width={480}>
            {/* Info toko */}
            <div style={{ background: T.gray50, border: `1px solid ${T.gray200}`, borderRadius: 12, padding: "12px 16px", marginBottom: 16, display: "flex", alignItems: "center", gap: 12 }}>
              <Icon.toko size={28} strokeWidth={1.75} color={T.gray400} />
              <div>
                <div style={{ fontWeight: 800, fontSize: 15, color: T.gray800 }}>{toko.nama}</div>
                <div style={{ fontSize: 12, color: T.gray400 }}>
                  {toko.kode && <span style={{ marginRight: 8 }}>Kode: <b>{toko.kode}</b></span>}
                  Status saat ini:{" "}
                  <span style={{ fontWeight: 700, color: currentOpt.color, background: currentOpt.bg, borderRadius: 99, padding: "1px 8px", fontSize: 11 }}>
                    <currentOpt.icon size={11} strokeWidth={2.5} style={{verticalAlign:"-1px"}} /> {toko.status || "Aktif"}
                  </span>
                </div>
              </div>
            </div>

            {/* Pilihan status */}
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.gray700, marginBottom: 10 }}>Ubah status toko menjadi:</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {STATUS_OPTS.map(opt => {
                  const isSelected = editStatusValue === opt.value;
                  const isCurrent = toko.status === opt.value;
                  return (
                    <div
                      key={opt.value}
                      onClick={() => setEditStatusValue(opt.value)}
                      style={{
                        cursor: "pointer",
                        border: `2px solid ${isSelected ? opt.color : T.gray200}`,
                        borderRadius: 12,
                        padding: "12px 16px",
                        background: isSelected ? opt.bg : T.white,
                        display: "flex", alignItems: "center", gap: 12,
                        transition: "all .15s",
                        opacity: isCurrent && !isSelected ? 0.6 : 1,
                      }}
                    >
                      <opt.icon size={22} strokeWidth={1.75} color={opt.color} />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: 14, color: isSelected ? opt.color : T.gray800 }}>
                          {opt.label}
                          {isCurrent && (
                            <span style={{ marginLeft: 8, fontSize: 10, background: T.gray200, color: T.gray600, borderRadius: 99, padding: "1px 7px" }}>
                              Status saat ini
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: T.gray500, marginTop: 2 }}>{opt.desc}</div>
                      </div>
                      <div style={{
                        width: 20, height: 20, borderRadius: "50%",
                        border: `2px solid ${isSelected ? opt.color : T.gray300}`,
                        background: isSelected ? opt.color : "transparent",
                        flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center"
                      }}>
                        {isSelected && <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#fff" }} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Peringatan khusus jika pilih Non-Aktif lewat jalur ini */}
            {editStatusValue === "Non-Aktif" && toko.status !== "Non-Aktif" && (
              <div style={{ background: T.orangeLt, border: `1px solid ${T.orange}55`, borderRadius: 10, padding: "10px 14px", marginBottom: 14, fontSize: 12 }}>
                <Icon.warning size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> <b>Catatan:</b> Mengubah status ke <b>Non-Aktif</b> via menu ini <b>tidak akan mengubah stok toko</b>.<br/>
                Jika ingin mencatat pengembalian stok, gunakan tombol <b>Tarik Toko</b> di view per Rute.
              </div>
            )}

            {/* ✅ Tanggal PASTI perubahan status + catatan opsional — dicatat
                ke riwayat status toko (dipakai Rekap → Siklus Wilayah). */}
            {changed && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: T.gray600, marginBottom: 4, display:"flex", alignItems:"center", gap:5 }}><Icon.calendar size={13} strokeWidth={2}/> Tanggal Perubahan (boleh digeser mundur)</div>
                <input type="date" value={editStatusTanggal} onChange={e=>setEditStatusTanggal(e.target.value)}
                  style={{ padding: "7px 10px", border: `1.5px solid ${T.gray200}`, borderRadius: 10, fontSize: 13, fontFamily: "inherit", marginBottom: 10 }} />
                <Input label="Catatan (opsional)" value={editStatusCatatan} onChange={v=>setEditStatusCatatan(v)}
                  placeholder="cth: toko tutup permanen, pindah rute, dsb." />
              </div>
            )}

            {/* Pesan info jika status tidak berubah */}
            {!changed && editStatusValue && (
              <div style={{ background: T.blueLt, border: `1px solid #BFDBFE`, borderRadius: 10, padding: "10px 14px", marginBottom: 14, fontSize: 12, color: T.blue }}>
                <Icon.idea size={14} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Status toko sudah <b>{editStatusValue}</b>. Tidak ada perubahan yang akan disimpan.
              </div>
            )}

            {/* Tombol aksi */}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 4 }}>
              <Btn variant="secondary" onClick={() => { setEditStatusModal(null); setEditStatusValue(""); setEditStatusCatatan(""); }}>Batal</Btn>
              <Btn
                onClick={konfirmasiEditStatusToko}
                disabled={!editStatusValue || !changed}
                style={{ opacity: (!editStatusValue || !changed) ? 0.5 : 1, cursor: (!editStatusValue || !changed) ? "not-allowed" : "pointer" }}
              >
                {selectedOpt ? `${selectedOpt.icon} Simpan — Ubah ke ${selectedOpt.label}` : "Simpan Perubahan"}
              </Btn>
            </div>
          </Modal>
        );
      })()}

      <div style={{ marginBottom:16 }}>
        <div style={{ fontSize:18, fontWeight:700, color:T.gray800, display:"flex", alignItems:"center", gap:7 }}><Icon.kontrol size={19} strokeWidth={2} /> Kontrol Bulanan</div>
        <div style={{ fontSize:12, color:T.gray400, marginBottom:12 }}>
          {data.length} entri
          {luarRuteDataForSummary.length>0 && <span style={{display:"inline-flex",alignItems:"center",gap:3}}> · <Icon.rute size={11} strokeWidth={2}/> +{luarRuteDataForSummary.length} luar rute</span>}
          {" "}· Rev: <b style={{ color:T.green }}>{fmtRp(totalRevData)}</b>
          {" "}· Bonus: <b style={{ color:T.gold }}>{fmt(totalBonusData)} pcs</b>
          {dataStillSyncing && (
            <span title="Data kontrol masih disinkronkan di latar belakang — angka Rev/Bonus di atas bisa masih bertambah" style={{ marginLeft:6, color:T.gold, fontWeight:700 }}>
              <Icon.refresh size={12} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:4}}/> masih memuat…
            </span>
          )}
        </div>

        {/* ✅ Kartu Diagnostik Cakupan Kontrol — khusus Admin/Manajer, supaya
            bisa memantau toko yang belum pernah dikontrol & sinyal dini
            "kemungkinan histori tahun lama belum dimuat" tanpa perlu unduh
            backup manual tiap kali mau cek. */}
        {isManajer && cakupanDiagnostik.totalRelevan > 0 && (
          <div style={{ background:cakupanDiagnostik.belumPernah.length>0?T.orangeLt:T.greenLt,
            border:`1px solid ${cakupanDiagnostik.belumPernah.length>0?T.orange:T.green}44`,
            borderRadius:12, marginBottom:8, overflow:"hidden" }}>
            <div onClick={()=>setDiagnostikOpen(o=>!o)}
              style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                padding:"10px 14px", cursor:"pointer", gap:10, flexWrap:"wrap" }}>
              <div style={{ fontSize:12.5, fontWeight:700,
                color:cakupanDiagnostik.belumPernah.length>0?T.orange:T.green }}>
                <Icon.stethoscope size={15} strokeWidth={2} style={{verticalAlign:"-3px", marginRight:6}}/> Diagnostik Cakupan Kontrol
                {" — "}
                {cakupanDiagnostik.belumPernah.length===0
                  ? "semua toko aktif sudah pernah dikontrol"
                  : `${fmt(cakupanDiagnostik.belumPernah.length)} dari ${fmt(cakupanDiagnostik.totalRelevan)} toko aktif belum pernah dikontrol`}
              </div>
              <span style={{ fontSize:11, color:T.gray500 }}>{diagnostikOpen?"▲ Tutup":"▼ Detail"}</span>
            </div>
            {diagnostikOpen && (
              <div style={{ padding:"0 14px 14px", fontSize:12.5, color:T.gray700 }}>
                {cakupanDiagnostik.belumPernah.length===0 ? (
                  <div style={{display:"flex",alignItems:"center",gap:6}}>Semua toko berstatus Aktif/Baru sudah punya minimal satu entri Kontrol Bulanan pada data yang termuat saat ini. <Icon.party size={15} strokeWidth={2}/></div>
                ) : (
                  <>
                    <div style={{ marginBottom:8 }}>
                      Toko ini status Aktif/Baru tapi <b>tidak ada satu pun entri Kontrol Bulanan</b> untuknya
                      di data yang sedang termuat di perangkat ini — kemungkinan belum pernah dikunjungi sales,
                      atau (kalau ada tahun lama yang belum dimuat, lihat catatan di bawah) histori lamanya
                      belum ikut terunduh.
                    </div>
                    {cakupanDiagnostik.berstokTanpaKontrol.length > 0 && (
                      <div style={{ background:"#FEF2F2", border:"1px solid #FCA5A5", borderRadius:10,
                        padding:"8px 12px", marginBottom:10, color:"#DC2626" }}>
                        <Icon.warning size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> <b>{fmt(cakupanDiagnostik.berstokTanpaKontrol.length)} toko</b> di antaranya sudah
                        punya <b>Stok tersimpan {'>'}0</b> di Master Toko meski tidak ada entri kontrol termuat —
                        patut dicek manual, karena baseline stoknya bisa salah kalau "Hitung Ulang Semua Stok"
                        dijalankan sebelum histori lamanya (kalau ada) dimuat.
                      </div>
                    )}
                    {cakupanDiagnostik.tahunBelumDimuat.length > 0 ? (
                      <div style={{ background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:10,
                        padding:"8px 12px", marginBottom:10, color:"#92400E" }}>
                        <Icon.calendar size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Ada data kontrol tahun <b>{cakupanDiagnostik.tahunBelumDimuat.join(", ")}</b> di cloud
                        yang belum dimuat ke perangkat ini. Muat dulu lewat menu <b>Cadangan/Admin → Muat Data
                        Tahun Lama</b> sebelum menyimpulkan toko-toko di atas benar-benar "belum pernah dikontrol".
                      </div>
                    ) : (
                      <div style={{ fontSize:11.5, color:T.gray500, marginBottom:10 }}>
                        Tidak ada tahun kontrol lama yang tertunda dimuat — jadi daftar di atas mencerminkan
                        histori penuh yang tersedia di cloud.
                      </div>
                    )}
                    <div style={{ marginBottom:10 }}>
                      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6, gap:8, flexWrap:"wrap" }}>
                        <div style={{ fontWeight:700 }}>
                          {diagnostikGroupBy==="wilayah" ? "Per Wilayah:" : "Per Rute:"}
                        </div>
                        <div style={{ display:"flex", gap:4, background:T.gray100, borderRadius:99, padding:2 }}>
                          <button onClick={()=>setDiagnostikGroupBy("wilayah")}
                            style={{ border:"none", cursor:"pointer", fontSize:11, fontWeight:700, borderRadius:99,
                              padding:"4px 10px", background:diagnostikGroupBy==="wilayah"?T.white:"transparent",
                              color:diagnostikGroupBy==="wilayah"?T.gray800:T.gray500,
                              boxShadow:diagnostikGroupBy==="wilayah"?"0 1px 2px rgba(0,0,0,.12)":"none" }}>Wilayah</button>
                          <button onClick={()=>setDiagnostikGroupBy("rute")}
                            style={{ border:"none", cursor:"pointer", fontSize:11, fontWeight:700, borderRadius:99,
                              padding:"4px 10px", background:diagnostikGroupBy==="rute"?T.white:"transparent",
                              color:diagnostikGroupBy==="rute"?T.gray800:T.gray500,
                              boxShadow:diagnostikGroupBy==="rute"?"0 1px 2px rgba(0,0,0,.12)":"none" }}>Rute</button>
                        </div>
                      </div>
                      {diagnostikGroupBy==="wilayah" ? (
                        cakupanDiagnostik.perWilayahSorted.map(([nama,cnt]) => (
                          <div key={nama} style={{ display:"flex", justifyContent:"space-between",
                            padding:"3px 0", borderBottom:`1px solid ${T.gray100}` }}>
                            <span>{nama}</span><b>{fmt(cnt)}</b>
                          </div>
                        ))
                      ) : (
                        <div style={{ maxHeight:260, overflowY:"auto" }}>
                          {cakupanDiagnostik.perRuteSorted.map(({rute,wilayah,cnt}) => (
                            <div key={`${wilayah}-${rute}`} style={{ display:"flex", justifyContent:"space-between",
                              padding:"3px 0", borderBottom:`1px solid ${T.gray100}` }}>
                              <span>{rute} <span style={{ color:T.gray400, fontSize:11 }}>({wilayah})</span></span>
                              <b>{fmt(cnt)}</b>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    {/* ✅ Mode: "Belum Pernah Sama Sekali" vs "Tidak Dikontrol dalam Rentang Waktu" */}
                    <div style={{ marginBottom:8 }}>
                      <div style={{ display:"flex", gap:4, background:T.gray100, borderRadius:99, padding:2, width:"fit-content" }}>
                        <button onClick={()=>setDiagnostikMode("never")}
                          style={{ border:"none", cursor:"pointer", fontSize:11, fontWeight:700, borderRadius:99,
                            padding:"5px 12px", background:diagnostikMode==="never"?T.white:"transparent",
                            color:diagnostikMode==="never"?T.gray800:T.gray500,
                            boxShadow:diagnostikMode==="never"?"0 1px 2px rgba(0,0,0,.12)":"none" }}>Belum Pernah Sama Sekali</button>
                        <button onClick={()=>setDiagnostikMode("rentang")}
                          style={{ border:"none", cursor:"pointer", fontSize:11, fontWeight:700, borderRadius:99,
                            padding:"5px 12px", background:diagnostikMode==="rentang"?T.white:"transparent",
                            color:diagnostikMode==="rentang"?T.gray800:T.gray500,
                            boxShadow:diagnostikMode==="rentang"?"0 1px 2px rgba(0,0,0,.12)":"none" }}>Tidak Dikontrol dalam Rentang Waktu</button>
                      </div>
                      {diagnostikMode==="rentang" && (
                        <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:8, flexWrap:"wrap" }}>
                          <span style={{ fontSize:12, color:T.gray600 }}>Tidak dikontrol lebih dari</span>
                          <input type="number" min={1} value={diagnostikRentangHari}
                            onChange={e=>setDiagnostikRentangHari(e.target.value)}
                            style={{ width:70, padding:"5px 8px", border:`1.5px solid ${T.gray200}`,
                              borderRadius:10, fontSize:12.5, fontFamily:"inherit", boxSizing:"border-box" }} />
                          <span style={{ fontSize:12, color:T.gray600 }}>hari terakhir</span>
                          <div style={{ display:"flex", gap:4 }}>
                            {[30,60,90].map(h => (
                              <button key={h} onClick={()=>setDiagnostikRentangHari(h)}
                                style={{ border:`1px solid ${T.gray200}`, cursor:"pointer", fontSize:10.5, fontWeight:700,
                                  borderRadius:99, padding:"3px 9px",
                                  background:Number(diagnostikRentangHari)===h?T.orange:T.white,
                                  color:Number(diagnostikRentangHari)===h?"#fff":T.gray500 }}>
                                {h===30?"1 bulan":h===60?"2 bulan":"3 bulan"}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    {/* ✅ Filter Wilayah/Rute + pencarian, khusus untuk daftar & ekspor di bawah —
                        supaya bisa saring daftar per wilayah/rute lalu ekspor terpisah per sales. */}
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:8 }}>
                      <Input label="Filter Wilayah" value={diagnostikFilterWilayahId}
                        onChange={v=>{ setDiagnostikFilterWilayahId(v); setDiagnostikFilterRuteId(""); }}
                        options={[{value:"",label:"Semua Wilayah"}, ...wilayahOpts]} />
                      <Input label="Filter Rute" value={diagnostikFilterRuteId}
                        onChange={setDiagnostikFilterRuteId}
                        options={[{value:"",label:"Semua Rute"}, ...diagnostikRuteOpts]} />
                    </div>
                    <InputTeks placeholder="Cari nama/kode toko..." value={diagnostikSearchQ}
                      onCommit={setDiagnostikSearchQ}
                      style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                        borderRadius:10, fontSize:12.5, fontFamily:"inherit", boxSizing:"border-box", marginBottom:10 }} />
                    <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
                      <Btn size="sm" variant="secondary" onClick={()=>setDiagnostikShowList(v=>!v)}>
                        {diagnostikShowList ? "Sembunyikan Daftar Toko" : "Lihat Daftar Toko"}
                      </Btn>
                      <Btn size="sm" variant="secondary" icon={Icon.download} disabled={diagnostikFiltered.length===0} onClick={()=>{
                        const rows = diagnostikFiltered.map(t => {
                          const rute = (db.rute||[]).find(r=>r.id===t.ruteId);
                          const wilayah = rute ? (db.wilayah||[]).find(w=>w.id===rute.wilayahId) : null;
                          return { kode:t.kode||"", nama:t.nama||"", wilayah:wilayah?.nama||"-", rute:rute?.nama||"-",
                            status:t.status, punyaStok: produkAktif.some(p=>Number(t[`stok_${p.id}`]||0)>0) ? "Ya" : "Tidak" };
                        });
                        const namaWilayahTerpilih = wilayahOpts.find(w=>w.value===diagnostikFilterWilayahId)?.label;
                        const namaRuteTerpilih = diagnostikRuteOpts.find(r=>r.value===diagnostikFilterRuteId)?.label;
                        const suffix = namaRuteTerpilih ? `_${namaRuteTerpilih}` : namaWilayahTerpilih ? `_${namaWilayahTerpilih}` : "";
                        exportExcel(rows,
                          [{key:"kode",label:"Kode"},{key:"nama",label:"Nama Toko"},{key:"wilayah",label:"Wilayah"},
                           {key:"rute",label:"Rute"},{key:"status",label:"Status"},{key:"punyaStok",label:"Sudah Ada Stok?"}],
                          "Toko Belum Pernah Dikontrol", `toko_belum_dikontrol${suffix}`);
                      }}>Ekspor Excel {diagnostikFiltered.length !== diagnostikBaseList.length ? `(${fmt(diagnostikFiltered.length)})` : ""}</Btn>
                      <span style={{ fontSize:11, color:T.gray400 }}>
                        Menampilkan {fmt(diagnostikFiltered.length)} dari {fmt(diagnostikBaseList.length)} toko
                        {diagnostikMode==="rentang" ? ` (tidak dikontrol >${diagnostikRentangHari} hari)` : ""}
                      </span>
                    </div>
                    {diagnostikShowList && (
                      <div style={{ marginTop:10, maxHeight:320, overflowY:"auto", border:`1px solid ${T.gray200}`, borderRadius:10 }}>
                        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:11.5 }}>
                          <thead>
                            <tr style={{ background:T.gray50, position:"sticky", top:0 }}>
                              <th style={{ padding:"6px 8px", textAlign:"left" }}>Toko</th>
                              <th style={{ padding:"6px 8px", textAlign:"left" }}>Wilayah / Rute</th>
                              <th style={{ padding:"6px 8px", textAlign:"center" }}>Stok?</th>
                            </tr>
                          </thead>
                          <tbody>
                            {diagnostikFiltered.map(t => {
                              const rute = (db.rute||[]).find(r=>r.id===t.ruteId);
                              const wilayah = rute ? (db.wilayah||[]).find(w=>w.id===rute.wilayahId) : null;
                              const punyaStok = produkAktif.some(p=>Number(t[`stok_${p.id}`]||0)>0);
                              return (
                                <tr key={t.id} style={{ borderTop:`1px solid ${T.gray100}` }}>
                                  <td style={{ padding:"5px 8px" }}>{t.nama}</td>
                                  <td style={{ padding:"5px 8px", color:T.gray500 }}>{wilayah?.nama||"-"} / {rute?.nama||"-"}</td>
                                  <td style={{ padding:"5px 8px", textAlign:"center" }}>{punyaStok ? <Icon.warning size={13} strokeWidth={2} color={T.orange}/> : "—"}</td>
                                </tr>
                              );
                            })}
                            {diagnostikFiltered.length===0 && (
                              <tr><td colSpan={3} style={{ padding:"12px 8px", textAlign:"center", color:T.gray400 }}>Tidak ada toko yang cocok dengan filter.</td></tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Toolbar aksi — ✅ Dirapikan: sebelumnya tombol-tombol ini cuma
            flex-wrap bebas (lebar tiap tombol beda-beda mengikuti isi teks),
            jadi barisnya patah tidak rata. Sekarang dibungkus 1 kartu putih
            bertepi seperti kartu "Mode Tabs" di tab Rekap, dengan CSS grid
            (auto-fit, lebar kolom seragam) supaya rapi & konsisten di layar
            HP — satu kartu besar, bukan tombol lepas berserakan. */}
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(150px, 1fr))",
          gap:8, background:T.white, border:`1px solid ${T.gray200}`, borderRadius:14,
          padding:10, boxShadow:"0 1px 4px rgba(0,0,0,.05)", marginBottom:8 }}>
          {/* Import langsung berlaku & dijurnal → khusus Admin/Manajer */}
          {!isSalesRestricted && <ImportMenu label="Import Kontrol" onTemplate={()=>downloadKontrolTemplate(db)} onParseRows={importKontrolFromRows} />}
          <Btn variant="secondary" icon={Icon.refresh} onClick={recalcAllTokoStok}
            style={{ width:"100%", justifyContent:"center" }}
            title="Hitung ulang stok Master Toko untuk semua toko yang pernah dikontrol, pakai data kontrol & penyesuaian yang sudah ada">
            Hitung Ulang Semua Stok
          </Btn>
          {(() => {
            // ── Kolom ekspor kontrol (tanpa React render, gunakan nilai plain) ──
            const kontrolExportCols = [
              { key:"id",           label:"ID" },
              { key:"tokoNama",     label:"Toko" },
              { key:"wilayahNama",  label:"Wilayah" },
              { key:"ruteNama",     label:"Rute" },
              { key:"tanggal",      label:"Tanggal" },
              ...produkAktif.flatMap(p=>[
                { key:`stok_${p.id}`,       label:`Stok ${p.nama||p.id}` },
                { key:`terjual_${p.id}`,    label:`Jual ${p.nama||p.id}` },
                { key:`bonusInput_${p.id}`, label:`Bonus ${p.nama||p.id} (pcs)` },
                { key:`rusak_${p.id}`, label:`Rusak ${p.nama||p.id} (pcs)` },
              ]),
              { key:"totalRevFmt",  label:"Revenue (Rp)" },
              { key:"totalBonus",   label:"Total Bonus (pcs)" },
              { key:"salesPelapor", label:"Sales Pelapor" },
              { key:"diterimaFmt",  label:"Diterima (Rp)" },
              { key:"tagihanLamaFmt", label:"Tagihan Lama (Rp)" },
              { key:"rusakTanggunganLabel", label:"Rusak Ditanggung" },
              { key:"piutangRusakFmt", label:"Piutang Rusak (Rp)" },
              { key:"statusLabel",  label:"Status" },
              { key:"catatan",      label:"Catatan" },
            ];
            // Dibangun HANYA saat tombol Ekspor diklik (lihat ExportMenu) — bukan tiap render.
            const kontrolExportData = () => [
              ...data.map(row=>({
                ...row,
                totalRevFmt: fmtRp(row.totalRev||0),
                salesPelapor: row.salesPelapor || "",
                diterimaFmt: fmtRp(uangDiterimaBaris(row)),
                tagihanLamaFmt: Number(row.tagihanLama) > 0 ? fmtRp(Number(row.tagihanLama)) : "",
                // Produk rusak yang dibayar toko/sales: tampilkan siapa penanggungnya + nilai piutangnya.
                rusakTanggunganLabel: piutangRusakBaris(row, produkAktif) > 0 ? TANGGUNGAN_RUSAK[tanggunganRusak(row)].label : "",
                piutangRusakFmt: piutangRusakBaris(row, produkAktif) > 0 ? fmtRp(piutangRusakBaris(row, produkAktif)) : "",
                statusLabel: row.catatanStatus
                  ? (CATATAN_STATUS[row.catatanStatus]?.label || row.catatanStatus)
                  : "Terjual",
                // Gaya teks di ekspor WhatsApp supaya status mudah dibedakan sekilas.
                ...(WA_GAYA_STATUS[row.catatanStatus || ""] || WA_GAYA_STATUS.manual),
              })),
              // ✅ Baris Penjualan Luar Rute yang cocok filter — sebelumnya
              // export ini cuma berisi entri Kontrol Bulanan, jadi kontribusi
              // luar rute (revenue & pcs) tidak pernah muncul di sini sama
              // sekali, hanya di Rekap.
              ...luarRuteDataForSummary.map(pl => ({
                ...pl,
                id: pl.id,
                tokoNama: `Penjualan Luar Rute${pl.ruteNama ? " — "+pl.ruteNama : ""}`,
                wilayahNama: pl.wilayahNama || "-",
                ruteNama: pl.ruteNama || "-",
                totalRevFmt: fmtRp(pl.totalRev||0),
                statusLabel: "Luar Rute",
                waGaya: "tebal", // penjualan → sama dengan Terjual (tanpa entri Keterangan)
                catatan: pl.keterangan || "",
              })),
              // Baris kosong pemisah
              { id:"", tokoNama:"", wilayahNama:"", ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              // Baris total
              { id:"TOTAL", tokoNama:"═══ TOTAL KESELURUHAN ═══",
                wilayahNama:"", ruteNama:"", tanggal:"",
                totalRevFmt: fmtRp(totalRevData),
                totalBonus: totalBonusData,
                statusLabel:`${data.length} entri${luarRuteDataForSummary.length ? ` + ${luarRuteDataForSummary.length} luar rute` : ""}`, catatan:"" },
              // Baris kosong
              { id:"", tokoNama:"", wilayahNama:"", ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              // Ringkasan
              { id:"", tokoNama:"RINGKASAN",        wilayahNama:"",                          ruteNama:"", tanggal:"", totalRevFmt:"",                              totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Total Entri Kontrol",  wilayahNama:String(data.length),          ruteNama:"", tanggal:"", totalRevFmt:"",                              totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Total Entri Luar Rute", wilayahNama:String(luarRuteDataForSummary.length), ruteNama:"", tanggal:"", totalRevFmt:"",                              totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Total Revenue",         wilayahNama:fmtRp(totalRevData),          ruteNama:"", tanggal:"", totalRevFmt:"",                              totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Uang Diterima dari Penjualan", wilayahNama:fmtRp(ringkasanUang.diterima), ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Piutang Timbul (kotor)", wilayahNama:fmtRp(ringkasanUang.piutangBaru), ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"  ↳ dari Setoran Kurang", wilayahNama:fmtRp(ringkasanUang.piutangSetoran), ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"  ↳ dari Produk Rusak (Toko)", wilayahNama:fmtRp(ringkasanUang.piutangRusakToko), ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"  ↳ dari Produk Rusak (Sales)", wilayahNama:fmtRp(ringkasanUang.piutangRusakSales), ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Tagihan Lama Diterima", wilayahNama:fmtRp(ringkasanUang.tagihanLama), ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Total Harus Disetor Sales", wilayahNama:fmtRp(ringkasanUang.total), ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Total Bonus (pcs)",     wilayahNama:String(totalBonusData),       ruteNama:"", tanggal:"", totalRevFmt:"",                              totalBonus:"", statusLabel:"", catatan:"" },
              { id:"", tokoNama:"Revenue Rata-rata",     wilayahNama:data.length ? fmtRp(Math.round(totalRevData/data.length)) : "Rp 0", ruteNama:"", tanggal:"", totalRevFmt:"", totalBonus:"", statusLabel:"", catatan:"" },
            ];
            return (
              <ExportMenu
                data={data} columns={cols}
                exportData={kontrolExportData} exportCols={kontrolExportCols}
                title="Kontrol Bulanan" filename={`kontrol_${filter.bulan||"semua"}`}
              />
            );
          })()}
          <Btn variant="secondary" size="sm" icon={Icon.calendar}
            style={{ width:"100%", justifyContent:"center" }}
            onClick={()=>setViewMode(v=>v==="table"?"monthly":"table")}>
            {viewMode==="table"?<><Icon.map size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/>View per Rute</>:<><Icon.kontrol size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/>View Tabel</>}
          </Btn>
          {bisaTambahToko && <Btn variant="secondary" style={{ width:"100%", justifyContent:"center" }} onClick={()=>{
            // Pre-fill rute dari filter aktif jika ada
            setTambahTokoForm({ nama:"", ruteId:filter.ruteId||"", status:"Aktif", catatan:"", produkIds:[] });
            setFotoTokoBaru(null);
            setTambahTokoModal(true);
          }} icon={Icon.toko}>Tambah Toko</Btn>}
          <Btn variant="secondary" style={{ width:"100%", justifyContent:"center" }} onClick={()=>openPenyesuaian("")} icon={Icon.wrench}>Penyesuaian Stok</Btn>
          <Btn variant="secondary" style={{ width:"100%", justifyContent:"center" }} onClick={openLuarRute} icon={Icon.rute}>Penjualan Luar Rute</Btn>
          {!isSalesRestricted && fotoAktif() && ringkasanFotoPerBulan.length > 0 && (
            <Btn variant="secondary" style={{ width:"100%", justifyContent:"center" }} onClick={()=>setBersihFotoModal(true)} icon={Icon.delete}>Bersihkan Foto Kontrol</Btn>
          )}
        </div>

        {/* ✅ "Tambah Kontrol" tetap jadi tombol utama (hijau, aksi paling
            sering dipakai) — dipisah di bawah grid supaya menonjol, full
            lebar layar, senada dengan gaya tombol utama di tab lain. */}
        <Btn onClick={openAdd} icon={Icon.add} style={{ width:"100%", justifyContent:"center", padding:"12px 20px", fontSize:14 }}>Tambah Kontrol</Btn>
      </div>

      {/* Modal Bersihkan Foto Kontrol (Admin/Manajer) */}
      {bersihFotoModal && !isSalesRestricted && (
        <Modal title="Bersihkan Foto Kontrol" onClose={()=>{ setBersihFotoModal(false); setBersihFotoBulan(""); }} width={460}>
          <div style={{ fontSize:12.5, color:T.gray600, lineHeight:1.5, marginBottom:12 }}>
            Melepas foto dari kontrol satu bulan penuh. Ini <b>hanya menghapus tampilan di aplikasi</b> (token foto di database).
            File di Cloudinary tidak ikut terhapus — untuk membebaskan storage, hapus juga di Cloudinary
            (Media Library → cari <b>YYYY-MM</b>, mis. 2026-11 → pilih semua → Delete).
            Foto yang sudah dihapus di Cloudinary tetap aman: aplikasi menampilkannya sebagai "Foto sudah dihapus".
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:6, maxHeight:280, overflowY:"auto" }}>
            {ringkasanFotoPerBulan.map(([b, i]) => (
              <label key={b} style={{ display:"flex", alignItems:"center", gap:8, padding:"8px 10px", borderRadius:10, cursor:i.terkunci?"not-allowed":"pointer",
                border:`1px solid ${bersihFotoBulan===b ? T.green : T.gray200}`, background: i.terkunci ? T.gray50 : "#fff", opacity: i.terkunci ? 0.6 : 1 }}>
                <input type="radio" name="bersihFotoBulan" disabled={i.terkunci} checked={bersihFotoBulan===b} onChange={()=>setBersihFotoBulan(b)} />
                <span style={{ fontWeight:700 }}>{b}</span>
                <span style={{ fontSize:12, color:T.gray600 }}>{i.foto} foto · {i.kontrol} kontrol{i.terkunci ? " · Tutup Buku" : ""}</span>
              </label>
            ))}
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:14 }}>
            <Btn variant="secondary" onClick={()=>{ setBersihFotoModal(false); setBersihFotoBulan(""); }}>Batal</Btn>
            <Btn variant="danger" disabled={!bersihFotoBulan} onClick={lepasFotoBulan}>Lepas Foto Bulan Ini</Btn>
          </div>
        </Modal>
      )}

      {/* Modal Tambah Toko Cepat */}
      {tambahTokoModal && (() => {
        const ruteOptsForToko = [...ruteScope] // Sales cuma boleh pilih rute wilayahnya sendiri
          .sort((a,b) => {
          const wA = (db.wilayah||[]).find(w=>w.id===a.wilayahId)?.nama||"";
          const wB = (db.wilayah||[]).find(w=>w.id===b.wilayahId)?.nama||"";
          const wCompare = wA.localeCompare(wB, "id", { sensitivity:"base" });
          if (wCompare !== 0) return wCompare;
          return naturalCompare(a.nama||"", b.nama||"");
        }).map(r => {
          const w = (db.wilayah||[]).find(x=>x.id===r.wilayahId);
          return { value:r.id, label:`${r.nama} (${w?.nama||"?"})` };
        });
        return (
          <Modal title={<><Icon.toko size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Tambah Toko Baru</>} onClose={()=>setTambahTokoModal(false)} width={480}>
            <div style={{ fontSize:12, color:T.gray400, marginBottom:16, background:T.blueLt,
              border:`1px solid #BFDBFE`, borderRadius:10, padding:"8px 12px" }}>
              <Icon.idea size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Toko baru langsung bisa dipilih di input Kontrol tanpa menutup halaman ini.
              Jika status <b>Baru</b>, sistem otomatis mencatat tanggal masuk dan akan upgrade ke <b>Aktif</b> setelah 30 hari.
            </div>
            <Input label="Nama Toko" value={tambahTokoForm.nama}
              onChange={v=>ttf("nama",v)} required placeholder="cth: Toko Barokah" />
            <SearchableSelect label="Rute" value={tambahTokoForm.ruteId}
              onChange={v=>ttf("ruteId",v)} options={ruteOptsForToko} required
              placeholder="Cari rute / wilayah..." />
            <Input label="Status Awal" value={tambahTokoForm.status}
              onChange={v=>ttf("status",v)}
              options={isSalesRestricted
                ? [{value:"Aktif",label:"Aktif"},{value:"Baru",label:"Baru (trial)"}]
                : [{value:"Aktif",label:"Aktif"},{value:"Baru",label:"Baru (trial)"},{value:"Non-Aktif",label:"Non-Aktif"}]} />
            <div style={{ marginBottom:14 }}>
              <div style={{ fontSize:12, fontWeight:600, color:T.gray600, marginBottom:8 }}>
                Produk yang Dititipkan (opsional — bisa diisi belakangan lewat Penyesuaian Stok):
              </div>
              {produkAktif.map(p => {
                const checked = (tambahTokoForm.produkIds||[]).includes(p.id);
                return (
                  <div key={p.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"8px 12px",
                    border:`1.5px solid ${checked?T.green:T.gray200}`, borderRadius:10, marginBottom:6,
                    background:checked?T.greenLt:T.white }}>
                    <label style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer", flex:1 }}>
                      <input type="checkbox" checked={checked}
                        onChange={e => {
                          const ids = tambahTokoForm.produkIds||[];
                          ttf("produkIds", e.target.checked ? [...ids,p.id] : ids.filter(x=>x!==p.id));
                          if (!e.target.checked) ttf(`stok_${p.id}`, 0);
                        }}
                        style={{ accentColor:T.green }} />
                      <span style={{ fontSize:13, fontWeight:600 }}>{p.nama}</span>
                      <span style={{ fontSize:11, color:T.gray400 }}>{fmtRp(p.harga)}</span>
                    </label>
                    {checked && (
                      <input type="number" min="0" placeholder="Stok awal"
                        value={tambahTokoForm[`stok_${p.id}`]||""}
                        onChange={e=>ttf(`stok_${p.id}`, e.target.value)}
                        style={{ width:90, padding:"6px 8px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:13, fontFamily:"inherit" }} />
                    )}
                  </div>
                );
              })}
            </div>
            <Input label="Catatan" value={tambahTokoForm.catatan||""} onChange={v=>ttf("catatan",v)}
              type="textarea" placeholder="Opsional" />
            <FotoTokoBaruInput file={fotoTokoBaru} setFile={setFotoTokoBaru} bisaUbah={bisaUbahFotoToko} />
            <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
              <Btn variant="secondary" onClick={()=>setTambahTokoModal(false)}>Batal</Btn>
              <Btn onClick={submitTambahToko} icon={Icon.checkCircle}>Simpan Toko</Btn>
            </div>
          </Modal>
        );
      })()}

      {/* Modal Penyesuaian Stok (kejadian lapangan di luar siklus kontrol rutin) */}
      {penyesuaianModal && penyesuaianForm && (
        <Modal title={<><Icon.wrench size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Penyesuaian Stok Lapangan</>} onClose={()=>{ setPenyesuaianModal(false); setPenyesuaianForm(null); }} width={560}>
          <div style={{ fontSize:12, color:T.gray600, marginBottom:14, background:T.blueLt,
            border:`1px solid #BFDBFE`, borderRadius:10, padding:"8px 12px" }}>
            <Icon.idea size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Gunakan untuk mencatat kejadian di toko <b>di luar kunjungan kontrol rutin</b> — misal laporan sales
            ada tambahan stok, stok berkurang (rusak/hilang), atau sebagian produk ditarik. Stok di Master Toko
            akan otomatis diperbarui.
          </div>
          <SearchableSelect label="Toko" value={penyesuaianForm.tokoId}
            onChange={v=>pf("tokoId",v)} options={allTokoOpts} required placeholder="Cari toko..." />
          <div className="gw-grid2" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
            <Input label="Tanggal" value={penyesuaianForm.tanggal} onChange={v=>pf("tanggal",v)} type="date" required />
            <Input label="Jenis Penyesuaian" value={penyesuaianForm.jenis} onChange={v=>pf("jenis",v)}
              options={[{value:"Tambah",label:"Tambah Stok"},{value:"Kurang",label:"Kurang Stok"},{value:"Tarik",label:"Tarik Sebagian Produk"}]} />
          </div>
          <div style={{ marginTop:10, marginBottom:6, fontSize:12, fontWeight:600, color:T.gray600 }}>Jumlah per Produk:</div>
          <div className="gw-grid2" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:10 }}>
            {(() => {
              const tokoTerpilih = (db.toko||[]).find(t=>t.id===penyesuaianForm.tokoId);
              const produkIdsToko = tokoTerpilih?.produkIds||[];
              return produkAktif.map(p=>{
                const belumDijual = penyesuaianForm.tokoId && !produkIdsToko.includes(p.id);
                return (
                  <Input key={p.id}
                    label={<>{p.nama}{belumDijual && penyesuaianForm.jenis==="Tambah" && (
                      <span style={{ marginLeft:6, fontSize:9, fontWeight:700, color:T.blue,
                        background:T.blueLt, border:`1px solid #BFDBFE`, borderRadius:99, padding:"1px 6px" }}>
                        🆕 produk baru untuk toko ini
                      </span>
                    )}</>}
                    value={nilaiInput(penyesuaianForm[`jumlah_${p.id}`])} placeholder="-"
                    onChange={v=>pf(`jumlah_${p.id}`,v)} type="number" />
                );
              });
            })()}
          </div>
          {(() => {
            const tokoTerpilih = (db.toko||[]).find(t=>t.id===penyesuaianForm.tokoId);
            const produkIdsToko = tokoTerpilih?.produkIds||[];
            const adaProdukBaru = penyesuaianForm.jenis==="Tambah" && produkAktif.some(p =>
              Number(penyesuaianForm[`jumlah_${p.id}`]||0) > 0 && penyesuaianForm.tokoId && !produkIdsToko.includes(p.id));
            return adaProdukBaru ? (
              <div style={{ fontSize:11, color:T.blue, background:T.blueLt, border:`1px solid #BFDBFE`,
                borderRadius:10, padding:"6px 10px", marginBottom:10 }}>
                <Icon.idea size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Produk bertanda <Icon.new size={12} strokeWidth={2} style={{verticalAlign:"-2px"}}/> akan otomatis ditambahkan ke daftar "Produk yang Dijual" toko ini saat disimpan.
              </div>
            ) : null;
          })()}
          <Input label="Dicatat Oleh (admin/sales)" value={penyesuaianForm.dicatatOleh||""} onChange={v=>pf("dicatatOleh",v)} placeholder="Nama pencatat" />
          <Input label="Catatan / Alasan" value={penyesuaianForm.catatan||""} onChange={v=>pf("catatan",v)}
            type="textarea" placeholder="cth: Laporan sales — 2 botol rusak saat kunjungan" />
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>{ setPenyesuaianModal(false); setPenyesuaianForm(null); }}>Batal</Btn>
            <Btn onClick={submitPenyesuaian} icon={Icon.checkCircle}>Simpan Penyesuaian</Btn>
          </div>
        </Modal>
      )}

      {/* Modal Penjualan Luar Rute (toko/rute tidak diketahui sales) */}
      {luarRuteModal && luarRuteForm && (
        <Modal title={<><Icon.rute size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Penjualan Luar Rute</>} onClose={()=>{ setLuarRuteModal(false); setLuarRuteForm(null); }} width={560}>
          <div style={{ fontSize:12, color:T.gray600, marginBottom:14, background:T.goldLt||"#FEF9E7",
            border:`1px solid ${T.gold}55`, borderRadius:10, padding:"8px 12px" }}>
            <Icon.idea size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Gunakan ini jika sales <b>menjual produk di luar rute kontrol saat itu</b> (rute lain pada waktu yang sama,
            atau penjualan perorangan) dan <b>tidak tahu/lupa nama toko & rutenya</b>. Penjualan tetap tercatat &
            masuk laporan pendapatan, tanpa terikat ke toko manapun — namun tetap <b>dikaitkan ke wilayah</b>
            supaya ikut terhitung di Rekap Siklus wilayah tsb saat siklus kontrolnya selesai.
            Jika sales <b>tahu nama toko & rutenya</b>, gunakan tombol <b>＋ Tambah Kontrol</b> seperti biasa.
          </div>
          <div className="gw-grid2" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
            <Input label="Wilayah" value={luarRuteForm.wilayahId||""}
              onChange={v=>setLuarRuteForm(p=>({ ...p, wilayahId:v, ruteId:"",
                ...(!salesLuarManualRef.current ? { dicatatOleh: salesPerWilayah[v]?.utama || "" } : {}) }))}
              options={wilayahOpts} required placeholder="Pilih wilayah..." disabled={!bisaPilihWilayah}
              hint={!bisaPilihWilayah ? "Terkunci ke wilayah tugasmu" : "Wilayah tugas sales — penjualan ini akan ikut masuk ke Rekap Siklus wilayah ini"} />
            <Input label="Tanggal" value={luarRuteForm.tanggal} onChange={v=>lf("tanggal",v)} type="date" required />
          </div>
          <div className="gw-grid2" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
            <Input label="Rute (opsional)" value={luarRuteForm.ruteId||""} onChange={v=>lf("ruteId",v)}
              options={luarRuteRuteOpts} placeholder="Pilih rute jika diketahui..."
              hint="Isi jika tahu rute sumbernya, supaya penjualan ini ikut masuk ke Revenue per Rute (bukan cuma per Wilayah)" />
            <div>
              <div style={{ fontSize:11, color:T.gray500, marginBottom:3 }}>Dicatat Oleh (sales)</div>
              <input list="gw-sales-luar" value={luarRuteForm.dicatatOleh||""}
                onChange={e=>{ salesLuarManualRef.current = true; lf("dicatatOleh", e.target.value); }}
                placeholder="Terisi otomatis sesuai wilayah — bisa diubah"
                style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                  borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
              <datalist id="gw-sales-luar">
                {(luarRuteForm.wilayahId ? (salesPerWilayah[luarRuteForm.wilayahId]?.opsi || []) : salesOpts.map(o => o.value))
                  .map(n => <option key={n} value={n} />)}
              </datalist>
            </div>
          </div>
          <Input label="Keterangan (opsional)" value={luarRuteForm.keterangan||""} onChange={v=>lf("keterangan",v)}
            type="textarea" placeholder="cth: dijual di rute 2 saat kontrol rute 1 / penjualan perorangan ke kenalan" />
          <div style={{ marginTop:10, marginBottom:6, fontSize:12, fontWeight:600, color:T.gray600 }}>Jumlah Terjual & Bonus per Produk:</div>
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(170px,1fr))", gap:10, marginBottom:10 }}>
            {produkAktif.map(p => {
              const terjual = Number(luarRuteForm[`terjual_${p.id}`]||0);
              return (
                <div key={p.id} style={{ background:terjual>0?T.greenLt:T.gray50, borderRadius:12,
                  padding:"12px", border:`1.5px solid ${terjual>0?T.green+"44":T.gray200}`, transition:"all .2s" }}>
                  <div style={{ fontSize:12, fontWeight:800, color:T.gray800, marginBottom:10 }}>{p.nama}</div>
                  <div style={{ marginBottom:8 }}>
                    <div style={{ fontSize:11, color:T.gray500, marginBottom:3 }}>Terjual</div>
                    <input type="number" value={nilaiInput(luarRuteForm[`terjual_${p.id}`])} placeholder="-"
                      onChange={e=>lf(`terjual_${p.id}`,e.target.value)} min={0}
                      style={{ width:"100%", padding:"6px 10px", border:`1.5px solid ${terjual>0?T.green:T.gray200}`,
                        borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
                  </div>
                  <div>
                    <div style={{ fontSize:11, color:T.gold, marginBottom:3, display:"flex", alignItems:"center", gap:4 }}><Icon.gift size={12} strokeWidth={2}/> Bonus Produk (pcs)</div>
                    <input type="number" value={nilaiInput(luarRuteForm[`bonusInput_${p.id}`])} placeholder="-"
                      onChange={e=>lf(`bonusInput_${p.id}`,e.target.value)} min={0}
                      style={{ width:"100%", padding:"6px 10px", border:`1.5px solid ${T.gray200}`,
                        borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
                  </div>
                </div>
              );
            })}
          </div>
          <FotoKunjunganInput draft={fotoLuar} setDraft={setFotoLuar} record={null} kontrolId="" />
          {(() => {
            let estRev = 0;
            produkAktif.forEach(p => { estRev += Number(luarRuteForm[`terjual_${p.id}`]||0) * (p.harga||0); });
            return estRev > 0 ? (
              <div style={{ fontSize:12, color:T.green, background:T.greenLt, border:`1px solid ${T.green}33`,
                borderRadius:10, padding:"8px 12px", marginBottom:10 }}>
                <Icon.wallet size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Estimasi pendapatan: <b>{fmtRp(estRev)}</b>
              </div>
            ) : null;
          })()}
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>{ setLuarRuteModal(false); setLuarRuteForm(null); }}>Batal</Btn>
            <Btn onClick={()=>denganLokasi(submitLuarRef, harusLokasi)} disabled={mencariLokasi} icon={Icon.checkCircle}>{mencariLokasi ? "Mengambil lokasi…" : "Simpan Penjualan"}</Btn>
          </div>
        </Modal>
      )}

      {/* Filter: Wilayah → Rute → Bulan */}
      {isSalesRestricted && (
        <div style={{ background:T.greenLt, border:`1px solid ${T.greenMid}44`, borderRadius:10,
          padding:"8px 14px", marginBottom:12, fontSize:12, color:T.green, display:"flex", alignItems:"center", gap:8 }}>
          <Icon.lock size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Anda hanya dapat melihat data wilayah: <b>{namaWilayah(salesWilayahIds, db.wilayah) || "belum diatur — hubungi Admin"}</b>
        </div>
      )}
      <div style={{ display:"flex", justifyContent:"flex-end", marginBottom:8 }}>
        <Btn variant="secondary" size="sm" icon={Icon.note} onClick={()=>{
          const nama = (list, id) => (list||[]).find(x=>x.id===id)?.nama;
          const keterangan = [
            filter.bulan && `Bulan: ${filter.bulan}`, filter.tanggal && `Tanggal: ${filter.tanggal}`,
            (filter.dari || filter.sampai) && `Periode: ${filter.dari||"awal"} s.d. ${filter.sampai||"sekarang"}`,
            filter.wilayahId && `Wilayah: ${nama(db.wilayah, filter.wilayahId)}`, filter.ruteId && `Rute: ${nama(db.rute, filter.ruteId)}`,
            filter.salesPelapor && `Sales: ${filter.salesPelapor}`,
            filter.catatanStatus && `Status: ${CATATAN_STATUS[filter.catatanStatus]?.label || "Isi Manual"}`,
            filter.q && `Cari: ${filter.q}`,
          ].filter(Boolean).join("\n");
          const disetujui = data.filter(bolehKirimWa);
          const bagian = teksWaMassal(disetujui, luarRuteDataForSummary, produkAktif, { keterangan,
            statusLabel: r => r.catatanStatus ? (CATATAN_STATUS[r.catatanStatus]?.label || r.catatanStatus) : "Terjual" });
          if (!bagian.length) return alert("Tidak ada hasil kontrol yang disetujui pada filter ini.");
          setWaMassal({ bagian, foto: [
            ...disetujui.map((r, i) => ({ rec: r, label: `${i + 1}. ${r.tokoNama} ${r.tanggal}` })),
            ...luarRuteDataForSummary.map((r, i) => ({ rec: r, label: `L${i + 1}. Luar rute ${r.wilayahNama} ${r.tanggal}` })),
          ] });
        }}>Kirim rekap ke WhatsApp</Btn>
      </div>
      <FilterBar filters={[
        { key:"q",         label:"Cari Toko",value:filterLive.q,         placeholder:"Nama atau kode toko..." },
        { key:"bulan",     label:"Bulan",    value:filterLive.bulan,     type:"month", placeholder:"2026-06" },
        // ✅ Filter Tgl Kontrol: menyaring ke SATU tanggal kunjungan yang
        // persis (berbeda dengan "Bulan" yang menyaring satu bulan penuh) —
        // mempermudah mencari rute yang dikontrol pada tanggal tertentu di
        // bulan yang sama. Lihat juga kartu "Ringkasan Tanggal Kontrol" di
        // bawah untuk melihat tanggal mana saja yang punya entri Kontrol.
        { key:"tanggal",   label:"Tgl Kontrol", value:filterLive.tanggal, type:"date" },
        // Rentang tanggal (mis. satu perjalanan Sales yang uangnya ditumpuk sampai akhir):
        // dipakai bersama filter Sales/Wilayah/Rute untuk memvalidasi laporan WhatsApp.
        { key:"dari",      label:"Dari Tgl",   value:filterLive.dari||"",   type:"date" },
        { key:"sampai",    label:"Sampai Tgl", value:filterLive.sampai||"", type:"date" },
        { key:"salesPelapor", label:"Sales Pelapor", value:filterLive.salesPelapor||"", options:salesOptsFilter },
        ...(bisaPilihWilayah ? [{ key:"wilayahId", label:"Wilayah",  value:filterLive.wilayahId, options:wilayahOpts }] : []),
        { key:"ruteId",    label:"Rute",     value:filterLive.ruteId,    options:ruteOpts },
        { key:"catatanStatus", label:"Status Kunjungan", value:filterLive.catatanStatus,
          options:[
            { value:"manual",  label:"Isi Manual (normal)" },
            { value:"tutup",   label:"Toko Tutup" },
            { value:"terjual", label:"Tidak Terjual" },
            { value:"masalah", label:"Bermasalah" },
          ] },
      ]} onChange={(k,v)=>{
        if (k==="wilayahId") setFilter(p=>{
          // Ganti wilayah → pilihan Sales Pelapor ikut wilayah itu; nama yang
          // tidak termasuk sales wilayah baru dilepas supaya tabel tidak kosong tanpa sebab.
          const opsiBaru = v ? (salesPerWilayah[v]?.opsi || []) : null;
          const salesMasihCocok = !p.salesPelapor || !opsiBaru || opsiBaru.some(n => normTxt(n) === normTxt(p.salesPelapor));
          return { ...p, wilayahId:v, ruteId:"", salesPelapor: salesMasihCocok ? p.salesPelapor : "" };
        });
        else setFilter(p=>({...p,[k]:v}));
      }} onReset={()=>setFilter({wilayahId: wilayahDefault, ruteId:"", bulan:"", tanggal:"", dari:"", sampai:"", salesPelapor:"", q:"",
        cekTanggal: hariIniLokal(), hanyaBelumHariIni:false,
        catatanStatus:"", minJumlah:"", maxJumlah:"", kunjunganBerulang:false, piutangBelumTercatat:false})} />

      {/* Filter rentang Jumlah Penjualan (total pcs semua produk per entri)
          — membantu cari entri yang kelihatan janggal, mis. salah ketik
          angka kebesaran/kekecilan saat input kontrol. */}
      <div style={{ display:"flex", gap:10, alignItems:"flex-end", marginBottom:16, flexWrap:"wrap" }}>
        <div style={{ minWidth:130 }}>
          <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Jumlah Terjual Min</div>
          <input type="number" min="0" placeholder="cth: 0" value={filter.minJumlah}
            onChange={e=>setFilter(p=>({...p, minJumlah:e.target.value}))}
            style={{ padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", width:110 }} />
        </div>
        <div style={{ minWidth:130 }}>
          <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Jumlah Terjual Maks</div>
          <input type="number" min="0" placeholder="cth: 100" value={filter.maxJumlah}
            onChange={e=>setFilter(p=>({...p, maxJumlah:e.target.value}))}
            style={{ padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", width:110 }} />
        </div>
        {(filter.minJumlah!=="" || filter.maxJumlah!=="") && (
          <Btn variant="secondary" size="sm" onClick={()=>setFilter(p=>({...p, minJumlah:"", maxJumlah:""}))}>Reset Jumlah</Btn>
        )}
        {/* ✅ Filter Kunjungan Berulang: toko yang dikunjungi >1× dalam
            siklus yang sama — baik karena tutup (perlu diulang), dobel
            input, maupun sebab lain. Memudahkan verifikasi/audit entri. */}
        <label style={{ display:"flex", alignItems:"center", gap:6, fontSize:12, color:T.gray700,
          cursor:"pointer", padding:"7px 10px", border:`1.5px solid ${filter.kunjunganBerulang?T.orange:T.gray200}`,
          borderRadius:10, background:filter.kunjunganBerulang?T.orangeLt:T.white }}>
          <input type="checkbox" checked={!!filter.kunjunganBerulang}
            onChange={e=>setFilter(p=>({...p, kunjunganBerulang:e.target.checked}))} />
          <Icon.repeat size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Toko Dikunjungi &gt;1× (tutup/lainnya)
        </label>
        {!isSalesRestricted && (
          <label style={{ display:"flex", alignItems:"center", gap:6, fontSize:12, color:T.gray700,
            cursor:"pointer", padding:"7px 10px", border:`1.5px solid ${filter.piutangBelumTercatat?T.orange:T.gray200}`,
            borderRadius:10, background:filter.piutangBelumTercatat?T.orangeLt:T.white }}>
            <input type="checkbox" checked={!!filter.piutangBelumTercatat}
              onChange={e=>setFilter(p=>({...p, piutangBelumTercatat:e.target.checked}))} />
            <Icon.wallet size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Setoran Kurang, Piutang Belum Tercatat
          </label>
        )}
      </div>

      {/* ✅ Kartu Ringkasan Tanggal Kontrol — menampilkan tanggal apa saja
          (dalam Wilayah/Rute/Bulan yang sedang difilter) yang punya entri
          Kontrol, beserta Rute & Wilayah yang dikontrol di tanggal tsb.
          Klik salah satu tanggal untuk langsung menyaring tabel ke tanggal
          itu lewat filter "Tgl Kontrol" — mempermudah menelusuri data
          Kontrol yang sudah berlalu. */}
      {ringkasanTanggalKontrol.length > 0 && (
        <div style={{ background:T.white, border:`1px solid ${T.gray200}`, borderRadius:12,
          marginBottom:14, overflow:"hidden" }}>
          <div onClick={()=>setRingkasanTanggalOpen(o=>!o)}
            style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
              padding:"10px 14px", cursor:"pointer", gap:10, flexWrap:"wrap" }}>
            <div style={{ fontSize:12.5, fontWeight:700, color:T.gray700 }}>
              <Icon.calendarDays size={15} strokeWidth={2} style={{verticalAlign:"-3px", marginRight:6}}/> Ringkasan Tanggal Kontrol
              {" — "}{fmt(ringkasanTanggalKontrol.length)} tanggal{!filter.bulan && " (semua bulan yang termuat)"}
              {/* ✅ FIX (audit): baris ringkasan di atas kartu ini sudah
                  menampilkan badge "masih memuat…" saat dataStillSyncing,
                  tapi kartu ini sendiri (jumlah entri PER TANGGAL, sumber
                  datanya sama persis) tidak — jadi kelihatan seperti angka
                  final padahal bisa masih bertambah. Disamakan di sini. */}
              {dataStillSyncing && (
                <span title="Data kontrol masih disinkronkan di latar belakang — jumlah entri per tanggal di bawah bisa masih bertambah"
                  style={{ marginLeft:6, color:T.gold, fontWeight:700 }}>
                  <Icon.refresh size={11} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:3}}/>masih memuat…
                </span>
              )}
            </div>
            <span style={{ fontSize:11, color:T.gray500 }}>{ringkasanTanggalOpen?"▲ Tutup":"▼ Lihat Tanggal"}</span>
          </div>
          {ringkasanTanggalOpen && (
            <div style={{ padding:"0 14px 14px", maxHeight:320, overflowY:"auto" }}>
              {!filter.bulan && (
                <div style={{ fontSize:11.5, color:T.gray500, marginBottom:8 }}>
                  Tips: pilih filter <b>Bulan</b> di atas dulu supaya daftar tanggal di sini lebih ringkas & fokus ke satu bulan.
                </div>
              )}
              {ringkasanTanggalKontrol.map(({ tanggal, count, ruteList }) => (
                <div key={tanggal} onClick={()=>{ setFilter(p=>({...p, tanggal})); setRingkasanTanggalOpen(false); }}
                  style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:10,
                    padding:"8px 10px", borderRadius:10, cursor:"pointer",
                    background:filter.tanggal===tanggal ? T.blueLt : "transparent",
                    border:`1px solid ${filter.tanggal===tanggal ? T.blue+"55" : T.gray100}`,
                    marginBottom:6 }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:12.5, fontWeight:700, color:T.gray800 }}>{tanggal}</div>
                    <div style={{ fontSize:11, color:T.gray500, marginTop:2, display:"flex", flexWrap:"wrap", gap:5 }}>
                      {ruteList.map(r => (
                        <span key={`${tanggal}-${r.ruteNama}-${r.wilayahNama}`}
                          style={{ background:T.gray100, borderRadius:99, padding:"2px 8px" }}>
                          {r.ruteNama} <span style={{ color:T.gray400 }}>({r.wilayahNama})</span>{r.count>1 && <b> ×{r.count}</b>}
                        </span>
                      ))}
                    </div>
                  </div>
                  <Badge color={T.gray600} bg={T.gray100}>{fmt(count)} entri</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Summary per Produk — ✅ Diminimalkan jadi GRID 2 KOLOM KESAMPING
          (sama seperti gaya kartu StatCard di Tab Dashboard), bukan satu
          kolom penuh seperti sebelumnya, supaya lebih ringkas di layar HP.
          ✅ FIX SINKRON: memakai luarRuteDataForSummary (bukan luarRuteData
          mentah) — sehingga saat filter Status Kunjungan "🔵 Toko Tutup",
          "🟡 Tidak Terjual", atau "🔴 Bermasalah" aktif, kartu ini tidak lagi
          ikut menampilkan pcs terjual dari Penjualan Luar Rute yang memang
          tidak relevan dengan status kunjungan tsb. */}
      {produkAktif.length > 0 && (data.length > 0 || luarRuteDataForSummary.length > 0) && (
        <div className="gw-stat-grid gw-dash-stats" style={{ marginBottom:14 }}>
          {ringkasanProduk.map(({ p, totalTerjual, bonusTotal }) => {
            return (
              <StatCard key={p.id}
                label={p.nama}
                value={`${fmt(totalTerjual)} pcs`}
                sub={`Bonus: ${fmt(bonusTotal)} pcs · Rusak: ${fmt(rusakPerProduk[p.id])}`}
                icon={Icon.produk} color={T.gold} />
            );
          })}
        </div>
      )}

      {ringkasanUang.n > 0 && (
        <div style={{ marginBottom:14 }}>
          <div style={{ fontSize:12, fontWeight:700, color:T.gray600, marginBottom:6, display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
            <Icon.wallet size={13} strokeWidth={2}/> Ringkasan Uang (sesuai filter) · {ringkasanUang.n} kunjungan
            {luarRuteDataForSummary.length > 0 && (
              <span style={{ color:T.gray400, fontWeight:600 }}>· termasuk {luarRuteDataForSummary.length} Penjualan Luar Rute (dianggap diterima penuh)</span>
            )}
            {adaFilterAuditKunjungan && (
              <span style={{ color:T.gray400, fontWeight:600 }}>· Penjualan Luar Rute tidak dihitung (filter Sales/status/jumlah aktif)</span>
            )}
            {ringkasanUang.nMenunggu > 0 && (
              <span style={{ color:T.orange, fontWeight:600 }}>· {ringkasanUang.nMenunggu} entri menunggu persetujuan tidak dihitung</span>
            )}
          </div>
          <div className="gw-stat-grid gw-dash-stats">
            <StatCard label="Nilai Penjualan" value={fmtRp(ringkasanUang.nilai)}
              sub="pcs terjual × harga" icon={Icon.wallet} color={T.gold} />
            <StatCard label="Diterima dari Penjualan" value={fmtRp(ringkasanUang.diterima)}
              sub="nominal setoran (pas bila kosong)" icon={Icon.wallet} color={T.green} />
            <StatCard label="Piutang Timbul (kotor)" value={fmtRp(ringkasanUang.piutangBaru)}
              sub={ringkasanUang.piutangRusak > 0
                ? `setoran kurang ${fmtRp(ringkasanUang.piutangSetoran)} + produk rusak ${fmtRp(ringkasanUang.piutangRusak)} (toko ${fmtRp(ringkasanUang.piutangRusakToko)} · sales ${fmtRp(ringkasanUang.piutangRusakSales)})`
                : "setoran kurang dari nilai penjualan"}
              icon={Icon.warning} color={T.orange} />
            <StatCard label="Tagihan Lama Diterima" value={fmtRp(ringkasanUang.tagihanLama)}
              sub={`${ringkasanUang.nTagihan} kunjungan`} icon={Icon.checkCircle} color={T.blue} />
            <StatCard label="Total Harus Disetor Sales" value={fmtRp(ringkasanUang.total)}
              sub={ringkasanUang.piutangRusakSales > 0 ? "diterima + tagihan lama + rusak ditanggung sales" : "diterima + tagihan lama"} icon={Icon.wallet} color={T.green} />
          </div>
        </div>
      )}

      {viewMode==="monthly" ? (
        // View per Rute: tampilkan SEMUA toko di rute, baik yang sudah dikontrol maupun belum
        <div>
          {/* ✅ Filter: cari toko yang belum diinput kontrol pada tanggal tertentu */}
          <div style={{ background:T.orangeLt, border:`1px solid ${T.orange}55`, borderRadius:12,
            padding:"10px 16px", marginBottom:14, display:"flex", alignItems:"center", gap:14, flexWrap:"wrap" }}>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <span style={{ fontSize:13, fontWeight:700, color:T.orange, display:"inline-flex", alignItems:"center", gap:4 }}><Icon.search size={13} strokeWidth={2}/> Cek tanggal:</span>
              <input type="date" value={filter.cekTanggal}
                onChange={e=>setFilter(p=>({...p, cekTanggal:e.target.value}))}
                style={{ border:`1px solid ${T.orange}55`, borderRadius:10, padding:"5px 8px", fontSize:13 }} />
            </div>
            <label style={{ display:"flex", alignItems:"center", gap:6, fontSize:13, color:T.gray700, cursor:"pointer" }}>
              <input type="checkbox" checked={!!filter.hanyaBelumHariIni}
                onChange={e=>setFilter(p=>({...p, hanyaBelumHariIni:e.target.checked}))} />
              Hanya tampilkan toko yang <b>belum dikontrol</b> pada tanggal ini
            </label>
          </div>
          {(!filter.wilayahId && !filter.ruteId) && (
            <div style={{ background:T.blueLt, border:`1px solid ${T.blue}33`, borderRadius:12,
              padding:"10px 16px", marginBottom:14, fontSize:13, color:T.blue }}>
              <Icon.kontrol size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Menampilkan <b>semua toko</b> dari semua rute. Gunakan filter <b>Wilayah</b> atau <b>Rute</b> untuk mempersempit tampilan.
            </div>
          )}
          {tokoPerRute.length === 0 ? (
            <Card><div style={{ textAlign:"center", color:T.gray400, padding:24 }}>
              {filter.hanyaBelumHariIni
                ? "Semua toko sudah dikontrol pada tanggal ini."
                : "Belum ada toko aktif. Tambahkan toko terlebih dahulu di tab Toko."}
            </div></Card>
          ) : tokoPerRute.map(({ rute, wilayah, tokoList }, idx) => {
            const sebelum = tokoPerRute.slice(0, idx).reduce((n,x)=>n+x.tokoList.length, 0);
            if (sebelum >= batasKartu) return null;
            return (
            <Card key={rute.id} style={{ marginBottom:16 }}>
              {/* Header Rute */}
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                marginBottom:14, paddingBottom:10, borderBottom:`2px solid ${T.gray200}` }}>
                <div>
                  <div style={{ fontSize:15, fontWeight:800, color:T.gray800, display:"flex", alignItems:"center", gap:6 }}><Icon.rute size={16} strokeWidth={2}/> {rute.nama}</div>
                  <div style={{ fontSize:12, color:T.gray400 }}>{wilayah?.nama||"—"} · {tokoList.length} toko</div>
                </div>
                <div style={{ display:"flex", gap:10, fontSize:12 }}>
                  <span style={{ color:T.green, fontWeight:700 }}>
                    Rev: {fmtRp(tokoList.reduce((s,{entries})=>s+entries.reduce((ss,e)=>ss+e.totalRev,0),0))}
                  </span>
                  <span style={{ color:T.gold, fontWeight:700 }}>
                    Bonus: {fmt(tokoList.reduce((s,{entries})=>s+entries.reduce((ss,e)=>ss+(e.totalBonus||0),0),0))} pcs
                  </span>
                </div>
              </div>

              {/* Toko-toko dalam rute */}
              {tokoList.slice(0, batasKartu - sebelum).map(({ toko, entries, sudahDikontrolHariIni }) => {
                const sudahDikontrol = entries.length > 0;
                const lastEntry = entries[entries.length-1];
                return (
                  <div key={toko.id} style={{ marginBottom:12, border:`1px solid ${sudahDikontrol?T.green+"33":T.gray200}`,
                    borderRadius:12, overflow:"hidden" }}>
                    {/* Header Toko */}
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                      padding:"10px 14px", background:sudahDikontrol?T.greenLt:T.gray50, flexWrap:"wrap", gap:10 }}>
                      <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                        <span style={{ display:"inline-flex" }}>{sudahDikontrol?<Icon.checkCircle size={18} strokeWidth={2} color={T.green}/>:<Icon.refresh size={18} strokeWidth={2} color={T.gray400}/>}</span>
                        <div>
                          <div style={{ fontWeight:700, fontSize:14, color:T.gray800, display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
                            {toko.nama}
                            {toko.status === "Baru" && (
                              <span style={{ background:T.blue, color:"#fff", fontSize:10, fontWeight:700,
                                borderRadius:99, padding:"1px 8px", letterSpacing:"0.03em" }}>🆕 BARU</span>
                            )}
                          </div>
                          <div style={{ fontSize:11, color:T.gray400 }}>{toko.kode}</div>
                        </div>
                      </div>
                      <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
                        {sudahDikontrolHariIni
                          ? <Badge color={T.green} bg={T.greenLt}><Icon.checkCircle size={11} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:3}}/>Sudah ({filter.cekTanggal})</Badge>
                          : <Badge color={T.red} bg={T.redLt}><Icon.warning size={11} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:3}}/>Belum ({filter.cekTanggal})</Badge>}
                        {sudahDikontrol
                          ? <Badge color={T.green}>{entries.length}x kontrol</Badge>
                          : <Badge color={T.orange} bg={T.orangeLt}>Belum dikontrol</Badge>}
                        <Btn size="sm" icon={Icon.add} onClick={()=>openAddUntukToko(toko, rute.id, wilayah?.id||"")}>Tambah</Btn>
                        <Btn size="sm" variant="secondary" icon={Icon.wrench} onClick={() => openPenyesuaian(toko.id)}>
                          Penyesuaian
                        </Btn>
                        {!isSalesRestricted && (
                          <Btn size="sm" variant="secondary" icon={Icon.tag} onClick={() => openEditStatusModal(toko)}>
                            Status
                          </Btn>
                        )}
                        {toko.status !== "Non-Aktif" && (
                          <Btn size="sm" variant="danger" icon={Icon.dot} onClick={() => openTokoStatusModal(toko)}>
                            Tarik Toko
                          </Btn>
                        )}
                      </div>
                    </div>

                    {/* Data kontrol toko */}
                    {entries.length > 0 && (
                      <div style={{ overflowX:"auto" }}>
                        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                          <thead>
                            <tr style={{ background:T.gray50, borderTop:`1px solid ${T.gray200}` }}>
                              <th style={{ padding:"6px 10px", textAlign:"left", color:T.gray600, fontWeight:700 }}>Tanggal</th>
                              {produkAktif.map(p=>(
                                <th key={p.id} style={{ padding:"6px 10px", textAlign:"center", color:T.gray600, fontWeight:700 }}>
                                  {p.nama}
                                </th>
                              ))}
                              <th style={{ padding:"6px 10px", textAlign:"right", color:T.gray600, fontWeight:700 }}>Revenue</th>
                              <th style={{ padding:"6px 10px", textAlign:"right", color:T.gray600, fontWeight:700 }}>Bonus (pcs)</th>
                              <th style={{ padding:"6px 10px", textAlign:"center", color:T.gray600, fontWeight:700 }}>Status</th>
                              <th style={{ padding:"6px 10px", textAlign:"right", color:T.gray600, fontWeight:700 }}>Aksi</th>
                            </tr>
                          </thead>
                          <tbody>
                            {entries.map(e => {
                              const cs = e.catatanStatus ? (CATATAN_STATUS[e.catatanStatus]||CATATAN_STATUS.manual) : null;
                              const pendingKontrol = e.status === "menunggu";
                              const ditolakKontrol = e.status === "ditolak";
                              const adaFotoRiwayat = fotoAktif() && SLOT_KEYS.some(sl => e[fieldFoto(sl)]);
                              return (
                                <React.Fragment key={e.id}>
                                <tr style={{ background: pendingKontrol ? "#FFFBEB" : (cs?cs.bg:T.white), borderTop:`1px solid ${T.gray100}` }}>
                                  <td style={{ padding:"6px 10px", fontWeight:600 }}>{e.tanggal}</td>
                                  {produkAktif.map(p=>(
                                    <td key={p.id} style={{ padding:"6px 10px", textAlign:"center" }}>
                                      <div style={{ color:T.gray600, display:"flex", alignItems:"center", gap:3 }}><Icon.package size={11} strokeWidth={2}/>{fmtDash(e[`stok_${p.id}`])}</div>
                                      <div style={{ color:T.green, fontWeight:700, display:"flex", alignItems:"center", gap:3 }}><Icon.check size={12} strokeWidth={2.5}/>{fmtDash(e[`terjual_${p.id}`])}</div>
                                      {Number(e[`rusak_${p.id}`])>0 && <div style={{ color:T.red, fontSize:11 }}>Rusak {e[`rusak_${p.id}`]}{tanggunganRusak(e)!=="tidak" ? ` · ${TANGGUNGAN_RUSAK[tanggunganRusak(e)].label}` : ""}</div>}
                                    </td>
                                  ))}
                                  <td style={{ padding:"6px 10px", textAlign:"right", fontWeight:700, color:T.green }}>{fmtRp(e.totalRev)}</td>
                                  <td style={{ padding:"6px 10px", textAlign:"right", color:T.gold }}>{fmt(e.totalBonus)} pcs</td>
                                  <td style={{ padding:"6px 10px", textAlign:"center" }}>
                                    <div>
                                      {pendingKontrol && <div style={{marginBottom:2}}><Badge color={T.gold} bg="#FFFBEB"><Icon.refresh size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Menunggu Persetujuan</Badge></div>}
                                      {ditolakKontrol && <div style={{marginBottom:2}}><Badge color={T.red} bg={T.redLt}><Icon.closeCircle size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Stok Awal Ditolak</Badge></div>}
                                      {cs
                                        ? <Badge color={cs.color} bg={cs.bg}>{cs.label}</Badge>
                                        : <Badge color={T.green}><Icon.checkCircle size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Terjual</Badge>}
                                      {e.catatan && (
                                        <div style={{ fontSize:10, color:T.gray400, marginTop:2,
                                          maxWidth:120, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}
                                          title={e.catatan}>
                                          <Icon.note size={11} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:4}}/>{e.catatan}
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td style={{ padding:"6px 10px", textAlign:"right" }}>
                                    <div style={{ display:"flex", gap:4, justifyContent:"flex-end", flexWrap:"wrap" }}>
                                      {pendingKontrol && !isSalesRestricted && (
                                        <>
                                          <Btn variant="primary" size="sm" icon={Icon.checkCircle} onClick={()=>setujuiKontrolPengajuan(e.id)}>Setujui</Btn>
                                          <Btn variant="secondary" size="sm" icon={Icon.closeCircle} onClick={()=>tolakKontrolPengajuan(e.id)}>Tolak</Btn>
                                        </>
                                      )}
                                      {bolehKirimWa(e) && <Btn variant="secondary" size="sm" icon={Icon.note} onClick={()=>setKirimWa({ id:e.id })}>WhatsApp</Btn>}
                                      <Btn variant="secondary" size="sm" icon={Icon.edit} onClick={()=>openEdit(e)}>Edit</Btn>
                                      {e.hapusStatus==="menunggu" ? (
                                        <Badge color={T.gold} bg="#FFFBEB"><Icon.refresh size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Menunggu Hapus</Badge>
                                      ) : (
                                        <Btn variant="danger" size="sm" icon={Icon.delete} onClick={()=>handleHapusKontrolClick(e.id)}>
                                          {kontrolBisaLangsungHapus(e) ? "Hapus" : "Ajukan Hapus"}
                                        </Btn>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                                {adaFotoRiwayat && (
                                  <tr style={{ background: pendingKontrol ? "#FFFBEB" : (cs?cs.bg:T.white) }}>
                                    <td colSpan={produkAktif.length + 5} style={{ padding:"0 10px 8px" }}>
                                      <FotoKunjunganGaleri rec={e} bisaLepas={!isSalesRestricted} onLepas={lepasFotoKontrol} />
                                    </td>
                                  </tr>
                                )}
                                </React.Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Riwayat Penyesuaian Stok toko ini */}
                    {(() => {
                      const pzList = (db.penyesuaian||[])
                        .filter(pz => pz.tokoId===toko.id && (!filter.bulan || pz.tanggal?.startsWith(filter.bulan)))
                        .sort((a,b)=>(b.tanggal||"").localeCompare(a.tanggal||""));
                      if (pzList.length===0) return null;
                      return (
                        <div style={{ overflowX:"auto", borderTop:`1px solid ${T.gray200}` }}>
                          <div style={{ padding:"6px 10px", fontSize:11, fontWeight:700, color:T.gray500, display:"flex", alignItems:"center", gap:5 }}><Icon.wrench size={12} strokeWidth={2}/> Riwayat Penyesuaian Stok</div>
                          <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                            <tbody>
                              {pzList.map(pz => (
                                <tr key={pz.id} style={{ borderTop:`1px solid ${T.gray100}`, background: pz.status==="menunggu" ? "#FFFBEB" : "transparent" }}>
                                  <td style={{ padding:"6px 10px", fontWeight:600, whiteSpace:"nowrap" }}>{pz.tanggal}</td>
                                  <td style={{ padding:"6px 10px" }}>
                                    <Badge color={pz.jenis==="Tambah"?T.green:T.red} bg={pz.jenis==="Tambah"?T.greenLt:T.redLt}>
                                      {pz.jenis==="Tambah"?"Tambah":pz.jenis==="Kurang"?"Kurang":"Tarik Sebagian"}
                                    </Badge>
                                    {pz.status==="menunggu" && <span style={{marginLeft:4}}><Badge color={T.gold} bg="#FFFBEB"><Icon.refresh size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Menunggu</Badge></span>}
                                    {pz.status==="ditolak" && <span style={{marginLeft:4}}><Badge color={T.red} bg={T.redLt}><Icon.closeCircle size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Ditolak</Badge></span>}
                                  </td>
                                  <td style={{ padding:"6px 10px" }}>
                                    {produkAktif.filter(p=>Number(pz[`jumlah_${p.id}`]||0)>0)
                                      .map(p=>`${p.nama}: ${pz[`jumlah_${p.id}`]}`).join(" · ")}
                                  </td>
                                  <td style={{ padding:"6px 10px", color:T.gray400, fontSize:11 }}>
                                    {pz.dicatatOleh && <span style={{display:"inline-flex",alignItems:"center",gap:3}}><Icon.user size={11} strokeWidth={2}/>{pz.dicatatOleh}</span>}
                                    {pz.catatan && <span style={{ marginLeft:6, display:"inline-flex", alignItems:"center", gap:3 }}><Icon.note size={11} strokeWidth={2}/>{pz.catatan}</span>}
                                  </td>
                                  <td style={{ padding:"6px 10px", textAlign:"right", whiteSpace:"nowrap" }}>
                                    {pz.status==="menunggu" && !isSalesRestricted && (
                                      <>
                                        <Btn variant="primary" size="sm" icon={Icon.checkCircle} onClick={()=>setujuiPenyesuaian(pz)}>Setujui</Btn>
                                        {" "}
                                        <Btn variant="danger" size="sm" icon={Icon.closeCircle} onClick={()=>tolakPenyesuaian(pz)}>Tolak</Btn>
                                        {" "}
                                      </>
                                    )}
                                    {/* ✅ FIX SINKRONISASI: sebelumnya tombol Hapus di sini TIDAK dibatasi
                                        sama sekali — Sales (walau cuma bisa lihat toko wilayahnya sendiri)
                                        bisa menghapus SEMBARANG entri, termasuk yang SUDAH DISETUJUI Admin,
                                        tanpa perlu persetujuan apa pun. Padahal menghapus entri yang sudah
                                        disetujui langsung memicu recalcTokoStok() yang bisa memundurkan
                                        angka stok toko secara diam-diam. Alur approval "menunggu → disetujui/
                                        ditolak" cuma menjaga sisi PEMBUATAN, jadi sisi PENGHAPUSAN ini
                                        efektif jadi celah untuk melewati approval sepenuhnya. Dibatasi:
                                        Sales hanya boleh hapus pengajuannya sendiri yang MASIH "menunggu"
                                        (kalau salah input, bisa dibatalkan sendiri sebelum ditinjau) — begitu
                                        sudah "disetujui"/"ditolak", hanya Admin/Manajer yang boleh menghapus. */}
                                    {(!isSalesRestricted || pz.status==="menunggu") && (
                                    <Btn variant="danger" size="sm" icon={Icon.delete} onClick={()=>{
                                      if (!confirm("Hapus penyesuaian stok ini?")) return;
                                      deleteRecord("penyesuaian", pz.id);
                                      const remaining = (db.penyesuaian||[]).filter(x=>x.id!==pz.id);
                                      recalcTokoStok(toko.id, undefined, remaining, true);
                                      // ✅ FIX SINKRONISASI: sama seperti "Tolak" di atas — kalau penyesuaian
                                      // yang dihapus ini jenis "Tambah" dan sempat mendaftarkan produk baru
                                      // ke ceklis "Produk yang Dijual", hapus juga ceklisnya kalau tidak ada
                                      // alasan lain (riwayat Kontrol / penyesuaian lain yang tidak ditolak).
                                      if (pz.jenis === "Tambah") {
                                        const produkDiPengajuanIni = produkAktif.filter(p => Number(pz[`jumlah_${p.id}`]||0) > 0);
                                        const adaAlasanLain = (p) => {
                                          const adaKontrol = (db.kontrol||[]).some(k => k.tokoId===toko.id && k.status!=="menunggu" && k.status!=="ditolak" &&
                                            (Number(k[`stok_${p.id}`]||0)>0 || Number(k[`terjual_${p.id}`]||0)>0));
                                          const adaPenyesuaianLain = remaining.some(pz2 => pz2.tokoId===toko.id &&
                                            pz2.status!=="ditolak" && Number(pz2[`jumlah_${p.id}`]||0)>0);
                                          return adaKontrol || adaPenyesuaianLain;
                                        };
                                        const toRemove = produkDiPengajuanIni.filter(p=>!adaAlasanLain(p)).map(p=>p.id);
                                        if (toRemove.length > 0) {
                                          const existingIds = produkAktif.filter(p=>!!toko[`produk_${p.id}`]).map(p=>p.id);
                                          const finalIds = existingIds.filter(id=>!toRemove.includes(id));
                                          updateRecord("toko", toko.id, { produkIds: finalIds, ...buildProdukFlagUpdates(finalIds) });
                                        }
                                      } else if (pz.jenis === "Tarik") {
                                        // ✅ FIX SINKRONISASI (sama seperti "Tolak" di atas): kalau penyesuaian
                                        // "Tarik" yang dihapus ini sempat menghilangkan ceklis "Produk yang
                                        // Dijual", kembalikan lagi ceklisnya kalau tidak ada pengajuan "Tarik"
                                        // lain (belum ditolak) untuk produk yang sama.
                                        const produkDiPengajuanIni = produkAktif.filter(p => Number(pz[`jumlah_${p.id}`]||0) > 0);
                                        const masihAdaAlasanTarikLain = (p) => remaining.some(pz2 =>
                                          pz2.tokoId===toko.id && pz2.jenis==="Tarik" && pz2.status!=="ditolak" && Number(pz2[`jumlah_${p.id}`]||0)>0);
                                        const toRestore = produkDiPengajuanIni.filter(p=>!masihAdaAlasanTarikLain(p)).map(p=>p.id);
                                        if (toRestore.length > 0) {
                                          const existingIds = produkAktif.filter(p=>!!toko[`produk_${p.id}`]).map(p=>p.id);
                                          const finalIds = [...new Set(existingIds.concat(toRestore))];
                                          updateRecord("toko", toko.id, { produkIds: finalIds, ...buildProdukFlagUpdates(finalIds) });
                                        }
                                      }
                                    }}>Hapus</Btn>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </Card>
            );
          })}
          {tokoPerRute.reduce((n,x)=>n+x.tokoList.length, 0) > batasKartu && (
            <Btn variant="secondary" onClick={()=>setBatasKartu(n=>n+20)} style={{ width:"100%", justifyContent:"center" }}>Tampilkan 20 toko lagi</Btn>
          )}
        </div>
      ) : (
        <>
          <BulkActionBar
            selectedIds={selectedIds} total={data.length}
            onSelectAll={()=>toggleSelectAll(data, false)}
            onClearAll={()=>setSelectedIds([])}
            onDeleteSelected={deleteSelected} label="catatan kontrol" />
          <Card padding={0}>
            <Table columns={cols} data={data} onEdit={openEdit}
              rowStyle={(row) => {
                if (!row.catatanStatus) return null;
                const st = row.catatanStatus;
                if (CATATAN_STATUS[st]) return CATATAN_STATUS[st].bg;
                return null;
              }}
              onDelete={id=>{
                // ✅ Sama seperti tombol Hapus di view bulanan: kalau entri sudah
                // >24 jam & yang menghapus Sales, jangan hapus beneran — ubah jadi
                // pengajuan yang perlu disetujui Admin/Manajer.
                const rec = (db.kontrol||[]).find(k=>k.id===id);
                if (kontrolBisaLangsungHapus(rec)) {
                  if (rec && cekTutupBuku(rec.tanggal)) return;
                  { const w = peringatanHapusKontrolTerakhir(id); if (w && !confirm(w)) return; }
                  if (rec) kembalikanTagihanLama(rec);
                  voidJurnalSumber("kontrol", id, "Kontrol dihapus");
                  deleteRecord("kontrol", id);
                  const remaining = (db.kontrol||[]).filter(k=>k.id!==id);
                  if (rec?.tokoId) recalcTokoStok(rec.tokoId, remaining, undefined, true);
                } else {
                  requestHapusKontrol(id);
                }
              }}
              selectedIds={selectedIds} onToggleSelect={toggleSelect} onToggleSelectAll={toggleSelectAll} />
          </Card>
        </>
      )}

      {/* Daftar Penjualan Luar Rute (tidak terikat toko/rute) */}
      {(() => {
        // ✅ Ikut semua filter di toolbar atas, konsisten dengan tabel Kontrol
        // Bulanan di atasnya (sebelumnya cuma ikut filter Bulan, jadi kalau
        // Wilayah/Rute/Cari Toko diisi, daftar ini tetap menampilkan semua
        // data tanpa terpengaruh).
        const luarList = (db.penjualanLuar||[])
          .filter(pl =>
            bolehWilayah(pl.wilayahId) &&
            (!filter.bulan || pl.tanggal?.startsWith(filter.bulan)) &&
            (!filter.tanggal || pl.tanggal===filter.tanggal) &&
            (!filter.wilayahId || pl.wilayahId===filter.wilayahId) &&
            // ✅ Kalau ruteId sudah diisi sales, penjualan luar rute ini ikut
            // muncul saat filter Rute tsb dipilih. Kalau ruteId kosong (rute
            // memang tidak diketahui), tetap disembunyikan saat filter Rute
            // spesifik aktif — karena tidak bisa dipastikan cocok/tidak.
            (!filter.ruteId || pl.ruteId===filter.ruteId) &&
            (!filter.q || pl.keterangan?.toLowerCase().includes(filter.q.toLowerCase()) || pl.dicatatOleh?.toLowerCase().includes(filter.q.toLowerCase()))
          )
          .sort((a,b)=>(b.tanggal||"").localeCompare(a.tanggal||""));
        if (luarList.length===0) return null;
        const totalRevLuar = luarList.reduce((s,pl) => {
          let rev = 0;
          produkAktif.forEach(p => { rev += Number(pl[`terjual_${p.id}`]||0) * (p.harga||0); });
          return s + rev;
        }, 0);
        const totalBonusLuar = luarList.reduce((s,pl) => {
          let bonus = 0;
          produkAktif.forEach(p => { bonus += Number(pl[`bonusInput_${p.id}`]||0); });
          return s + bonus;
        }, 0);
        const PER_HALAMAN = 50;
        const jumlahHalaman = Math.ceil(luarList.length / PER_HALAMAN);
        const halaman = Math.min(halamanLuar, jumlahHalaman);
        return (
          <Card padding={0} style={{ marginTop:16 }}>
            <div style={{ padding:"12px 16px", borderBottom:`1px solid ${T.gray200}`,
              display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:8 }}>
              <div>
                <div style={{ fontSize:14, fontWeight:700, color:T.gray800, display:"flex", alignItems:"center", gap:6 }}><Icon.rute size={16} strokeWidth={2}/> Penjualan Luar Rute</div>
                <div style={{ fontSize:11, color:T.gray400 }}>
                  Penjualan di luar kunjungan rute normal (toko/rute tidak diketahui sales) · {luarList.length} entri
                  {" "}· Rev: <b style={{ color:T.green }}>{fmtRp(totalRevLuar)}</b>
                  {" "}· Bonus: <b style={{ color:T.gold }}>{fmt(totalBonusLuar)} pcs</b>
                </div>
              </div>
            </div>
            <div style={{ overflowX:"auto" }}>
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                <thead>
                  <tr style={{ background:T.gray50 }}>
                    <th style={{ padding:"8px 10px", textAlign:"left", fontSize:11, color:T.gray500 }}>Tanggal</th>
                    <th style={{ padding:"8px 10px", textAlign:"left", fontSize:11, color:T.gray500 }}>Wilayah</th>
                    <th style={{ padding:"8px 10px", textAlign:"left", fontSize:11, color:T.gray500 }}>Rute</th>
                    <th style={{ padding:"8px 10px", textAlign:"left", fontSize:11, color:T.gray500 }}>Produk Terjual</th>
                    <th style={{ padding:"8px 10px", textAlign:"left", fontSize:11, color:T.gray500 }}><Icon.gift size={11} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:3}}/>Bonus</th>
                    <th style={{ padding:"8px 10px", textAlign:"left", fontSize:11, color:T.gray500 }}>Keterangan</th>
                    <th style={{ padding:"8px 10px", textAlign:"left", fontSize:11, color:T.gray500 }}>Dicatat Oleh</th>
                    <th style={{ padding:"8px 10px", textAlign:"right", fontSize:11, color:T.gray500 }}>Rev</th>
                    <th style={{ padding:"8px 10px" }}></th>
                  </tr>
                </thead>
                <tbody>
                  {luarList.slice((halaman - 1) * PER_HALAMAN, halaman * PER_HALAMAN).map(pl => {
                    let rev = 0;
                    const produkTerjual = produkAktif
                      .filter(p => Number(pl[`terjual_${p.id}`]||0) > 0)
                      .map(p => { rev += Number(pl[`terjual_${p.id}`]||0) * (p.harga||0); return `${p.nama}: ${pl[`terjual_${p.id}`]}`; })
                      .join(" · ");
                    const bonusTerjual = produkAktif
                      .filter(p => Number(pl[`bonusInput_${p.id}`]||0) > 0)
                      .map(p => `${p.nama}: ${pl[`bonusInput_${p.id}`]}`)
                      .join(" · ");
                    const wilayahNama = wilayahByIdKontrol.get(pl.wilayahId)?.nama;
                    const ruteNama = ruteByIdKontrol.get(pl.ruteId)?.nama;
                    return (
                      <tr key={pl.id} style={{ borderTop:`1px solid ${T.gray100}` }}>
                        <td style={{ padding:"6px 10px", fontWeight:600, whiteSpace:"nowrap" }}>{pl.tanggal}</td>
                        <td style={{ padding:"6px 10px", fontWeight:600 }}>{wilayahNama || <span style={{ color:T.gray400 }}>—</span>}</td>
                        <td style={{ padding:"6px 10px" }}>{ruteNama || <span style={{ color:T.gray400 }}>—</span>}</td>
                        <td style={{ padding:"6px 10px" }}>{produkTerjual || "—"}</td>
                        <td style={{ padding:"6px 10px", color:T.gold }}>{bonusTerjual || <span style={{ color:T.gray400 }}>—</span>}</td>
                        <td style={{ padding:"6px 10px", color:T.gray500, maxWidth:220 }}>{pl.keterangan || <span style={{ color:T.gray400 }}>—</span>}<FotoKunjunganGaleri rec={pl} ukuran={48} /></td>
                        <td style={{ padding:"6px 10px", color:T.gray500 }}>{pl.dicatatOleh || <span style={{ color:T.gray400 }}>—</span>}</td>
                        <td style={{ padding:"6px 10px", textAlign:"right", fontWeight:700, color:T.green }}>{fmtRp(rev)}</td>
                        <td style={{ padding:"6px 10px", textAlign:"right" }}>
                          <Btn variant="secondary" size="sm" icon={Icon.note} onClick={()=>setKirimWa({ id:pl.id, luar:true })}>WhatsApp</Btn>{" "}
                          {!isSalesRestricted && (
                            <Btn variant="danger" size="sm" icon={Icon.delete} onClick={()=>deleteLuarRute(pl.id)}>Hapus</Btn>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {jumlahHalaman > 1 && (
              <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:12, padding:10 }}>
                <Btn size="sm" variant="secondary" disabled={halaman <= 1} onClick={()=>setHalamanLuar(halaman - 1)}>Sebelumnya</Btn>
                <span style={{ fontSize:12, color:T.gray600 }}>Halaman {halaman} dari {jumlahHalaman}</span>
                <Btn size="sm" variant="secondary" disabled={halaman >= jumlahHalaman} onClick={()=>setHalamanLuar(halaman + 1)}>Berikutnya</Btn>
              </div>
            )}
          </Card>
        );
      })()}

      {modal && (
        <Modal title={modal==="add"?"Tambah Kontrol Bulanan":"Edit Kontrol Bulanan"} onClose={()=>setModal(null)} width={600}>
          <div className="gw-grid2" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:4, minWidth:0 }}>
            {/* ✅ FIX: untuk Sales, field Wilayah dikunci (tidak bisa diganti) —
                sebelumnya dropdown ini terbuka untuk semua wilayah, jadi Sales
                bisa input kontrol ke wilayah manapun lewat modal ini. */}
            {!bisaPilihWilayah ? (
              <div>
                <div style={{ fontSize:12.5, fontWeight:600, color:T.gray600, marginBottom:5 }}>Wilayah</div>
                <div style={{ padding:"8px 10px", background:T.gray50, border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:13, color:T.gray700 }}>
                  <Icon.lock size={12} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:4}}/>{namaWilayah(salesWilayahIds, db.wilayah) || "Belum diatur"}
                </div>
              </div>
            ) : (
              <Input label="Wilayah" value={modalFilter.wilayahId} onChange={handleModalWilayahChange}
                options={wilayahOpts} hint="Pilih wilayah untuk mempersempit pilihan rute & toko" />
            )}
            <Input label="Rute" value={modalFilter.ruteId} onChange={handleModalRuteChange}
              options={modalRuteOpts} hint="Pilih rute untuk mempersempit pilihan toko" />
            <div style={{ gridColumn:"1/-1", minWidth:0 }}>
              <label style={{ display:"flex", alignItems:"center", gap:7, fontSize:12.5, color:T.gray600,
                marginBottom:8, cursor:"pointer", userSelect:"none" }}>
                <input type="checkbox" checked={hanyaBelumKontrol}
                  onChange={e=>setHanyaBelumKontrol(e.target.checked)}
                  style={{ accentColor:T.red, width:15, height:15, cursor:"pointer" }} />
                Tampilkan cuma yang <b>Belum Kontrol</b> di siklus berjalan
              </label>
              {modal==="add" && (db.toko||[]).length===0 && (
                <div style={{ background:T.redLt, border:`1px solid ${T.red}`, borderRadius:10, padding:"8px 12px", marginBottom:8, fontSize:12, color:T.red }}>
                  <Icon.warning size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/>{"Daftar toko di perangkat ini masih kosong. Sambungkan internet dan tunggu data toko terunduh dulu; kalau sinyal lemah ini bisa beberapa menit. Aplikasi tetap mencoba di latar belakang."}
                </div>
              )}
              {modal==="add" && (db.toko||[]).length>0 && dataStillSyncing && (
                <div style={{ background:T.orangeLt, border:`1px solid ${T.orange}`, borderRadius:10, padding:"8px 12px", marginBottom:8, fontSize:12, color:T.orange }}>
                  <Icon.refresh size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/>{"Data toko masih dimuat dari server, jadi toko yang dicari mungkin belum muncul. Tunggu sampai tulisan memuat hilang."} ({(db.toko||[]).length} toko sejauh ini)
                </div>
              )}
              <SearchableSelect
                label="Toko"
                value={form.tokoId}
                onChange={handleTokoChange}
                options={hanyaBelumKontrol ? modalTokoOpts.filter(o => o.extraBadge) : modalTokoOpts}
                required
                memuat={!modalSiap}
                placeholder="Ketik nama toko untuk mencari..."
                hint={
                  !modalSiap
                    ? "Menyiapkan daftar toko..."
                    : modalTokoOpts.length === 0
                    ? "Tidak ada toko Aktif/Baru untuk filter ini"
                    : hanyaBelumKontrol
                    ? `${modalTokoOpts.filter(o=>o.extraBadge).length} dari ${modalTokoOpts.length} toko belum ada kontrol berhasil di siklus berjalan`
                    : `${modalTokoOpts.length} toko tersedia (Aktif + Baru) · Toko Non-Aktif otomatis disembunyikan · 🆕 = toko baru`
                }
              />
              {/* Panel info status toko yang dipilih */}
              {form.tokoId && (() => {
                const toko = (db.toko||[]).find(t=>t.id===form.tokoId);
                if (!toko) return null;
                const isBaru = toko.status === "Baru";
                return (
                  <div style={{
                    marginTop: -8, marginBottom: 14,
                    background: isBaru ? T.blueLt : T.greenLt,
                    border: `1px solid ${isBaru ? "#93C5FD" : T.green+"33"}`,
                    borderRadius: 10, padding: "8px 12px",
                    display: "flex", alignItems: "flex-start", gap: 10, fontSize: 12
                  }}>
                    <span style={{ display:"flex", flexShrink:0 }}>{isBaru ? <Icon.new size={18} strokeWidth={2} color={T.blue}/> : <Icon.checkCircle size={18} strokeWidth={2} color={T.green}/>}</span>
                    <div style={{ minWidth:0, flex:1, wordBreak:"break-word" }}>
                      {renameToko?.tokoId === toko.id ? (
                        <div style={{ display:"flex", gap:6, alignItems:"center", flexWrap:"wrap" }}>
                          <input autoFocus value={renameToko.value}
                            onChange={e=>setRenameToko(r=>({ ...r, value:e.target.value }))}
                            style={{ flex:1, minWidth:120, padding:"5px 8px", border:`1.5px solid ${T.gray300}`,
                              borderRadius:10, fontSize:12.5, fontFamily:"inherit" }} />
                          <Btn size="sm" onClick={()=>{
                            const namaBaru = renameToko.value.trim();
                            if (!namaBaru) return alert("Nama toko tidak boleh kosong");
                            const dup = (db.toko||[]).some(t=>t.id!==toko.id && t.ruteId===toko.ruteId &&
                              t.nama.toLowerCase().trim()===namaBaru.toLowerCase());
                            if (dup && !confirm(`Sudah ada toko lain bernama "${namaBaru}" di rute yang sama. Tetap simpan?`)) return;
                            updateRecord("toko", toko.id, { nama: namaBaru });
                            setRenameToko(null);
                          }}>Simpan</Btn>
                          <Btn size="sm" variant="secondary" onClick={()=>setRenameToko(null)}>Batal</Btn>
                        </div>
                      ) : (
                        <>
                          <span style={{ fontWeight: 700, color: isBaru ? T.blue : T.green }}>
                            {toko.nama}
                          </span>
                          {/* ✅ Edit nama toko langsung dari sini — untuk kasus salah ketik
                              yang baru ketahuan saat kunjungan berikutnya. Manajer/Admin saja,
                              karena "nama" adalah field master (bukan operasional milik Sales). */}
                          {!isSalesRestricted && (
                            <button onClick={()=>setRenameToko({ tokoId: toko.id, value: toko.nama })}
                              style={{ marginLeft:6, border:"none", background:"transparent", cursor:"pointer",
                                fontSize:11, color:T.gray500, textDecoration:"underline", padding:0 }}>
                              <Icon.edit size={12} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:4}}/> Edit Nama
                            </button>
                          )}
                          <span style={{
                            marginLeft: 8,
                            background: isBaru ? T.blue : T.green,
                            color: "#fff", fontSize: 10, fontWeight: 700,
                            borderRadius: 99, padding: "1px 8px", whiteSpace:"nowrap", display:"inline-block"
                          }}>
                            {toko.status}
                          </span>
                          {toko.kode && <span style={{ marginLeft: 6, color: T.gray400 }}>· {toko.kode}</span>}
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}
              {/* ⚠️ Peringatan: toko yang dipilih SUDAH ada entri kontrol di tanggal yang sama */}
              {tokoSudahDikontrolHariIni && (
                <div style={{
                  marginTop: -8, marginBottom: 14,
                  background: T.redLt, border: `1px solid #FCA5A5`,
                  borderRadius: 10, padding: "8px 12px",
                  display: "flex", alignItems: "flex-start", gap: 10, fontSize: 12
                }}>
                  <span style={{ display:"flex", flexShrink:0, color:T.orange }}><Icon.warning size={18} strokeWidth={2}/></span>
                  <div style={{ color: T.red, minWidth:0, flex:1, wordBreak:"break-word" }}>
                    <b>Toko ini sudah dikontrol pada tanggal {form.tanggal}.</b>
                    <div style={{ color: T.gray500, marginTop: 2 }}>
                      {modal==="add"
                        ? "Menyimpan sekarang akan membuat entri kontrol KEDUA di hari yang sama untuk toko ini."
                        : "Ada entri kontrol lain untuk toko & tanggal yang sama."}
                    </div>
                  </div>
                </div>
              )}
            </div>
            <Input label="Tanggal Kontrol" value={form.tanggal} onChange={v=>f("tanggal",v)} type="date" required />
          </div>

          {selToko && (
            <div style={{ background:T.greenLt, borderRadius:10, padding:"10px 14px", marginBottom:14, fontSize:12 }}>
              <b style={{ color:T.green }}>Produk toko ini:</b>
              {" "}{produkModal.map(p=>p.nama).join(", ")||"Belum ada"}
            </div>
          )}

          {/* Stok, Terjual, & Bonus per produk */}
          <div style={{ marginBottom:14 }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, flexWrap:"wrap", marginBottom:4 }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.gray600, display:"flex", alignItems:"center", gap:5 }}><Icon.package size={13} strokeWidth={2}/> Stok, Penjualan & Bonus Produk</div>
              {/* ✅ Tarik Toko Ini: DISAMAKAN dengan alur "🏪 Tarik / Non-Aktifkan Toko"
                  yang sudah ada di view per rute — bukan sekadar mencentang "Ditarik"
                  di form ini. Klik tombol ini membuka modal konfirmasi yang sama
                  (input stok kembali ke gudang, catat Penyesuaian Stok otomatis,
                  ubah status toko jadi Non-Aktif di Master Toko). Setelah
                  dikonfirmasi, modal Tambah Kontrol ini otomatis ditutup karena
                  toko sudah tidak aktif — tidak perlu lagi entri kontrol bulanan
                  terpisah untuk kunjungan ini. */}
              {form.tokoId && (() => {
                const tokoTerpilih = (db.toko||[]).find(t=>t.id===form.tokoId);
                if (!tokoTerpilih || tokoTerpilih.status === "Non-Aktif") return null;
                return (
                  <Btn size="sm" variant="danger" onClick={() => openTokoStatusModal(tokoTerpilih)}>
                    <Icon.toko size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}}/> Tarik / Non-Aktifkan Toko Ini
                  </Btn>
                );
              })()}
            </div>
            <div style={{ fontSize:11, color:T.gray400, marginBottom:10 }}>Kolom <b style={{ color:T.gold }}>Bonus Produk</b> adalah jumlah <b>pcs produk</b> yang diberikan ke toko saat kunjungan ini</div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(170px,1fr))", gap:10 }}>
              {/* ✅ Urutan sekarang ikut field `urutan` yang diatur admin lewat
                  tombol ↑/↓ di Master Produk — SEBELUMNYA di sini ada regex
                  hardcode yang memaksa produk bernama "Roll On" selalu
                  tampil paling depan, spesifik untuk bisnis GWG dan tidak
                  cocok untuk client white label lain dengan produk beda.
                  Produk yang belum pernah diatur urutannya (data lama)
                  fallback ke urutan aslinya di array db.produk, supaya
                  tampilan yang sudah ada tidak tiba-tiba berubah. */}
              {produkModal.map(p => {
                const terjual = Number(form[`terjual_${p.id}`]||0);
                const bonusPcs = Number(form[`bonusInput_${p.id}`]||0);
                const ditarik = !!form[`ditarik_${p.id}`];
                return (
                  <div key={p.id} style={{ background:ditarik?T.redLt:(terjual>0?T.greenLt:T.gray50), borderRadius:12,
                    padding:"12px", border:`1.5px solid ${ditarik?T.red:(terjual>0?T.green+"44":T.gray200)}`, transition:"all .2s" }}>
                    <div style={{ fontSize:12, fontWeight:800, color:T.gray800, marginBottom:10 }}>
                      {p.nama}
                      {terjual>0 && !ditarik && <span style={{ marginLeft:6, fontSize:10, background:T.green, color:"#fff", borderRadius:99, padding:"1px 6px", display:"inline-flex", alignItems:"center", gap:2 }}><Icon.check size={9} strokeWidth={2.5}/>Laku</span>}
                      {ditarik && <span style={{ marginLeft:6, fontSize:10, background:T.red, color:"#fff", borderRadius:99, padding:"1px 6px", display:"inline-flex", alignItems:"center", gap:2 }}><Icon.arrowDown size={9} strokeWidth={2.5}/>Ditarik</span>}
                    </div>
                    <label style={{ display:"flex", alignItems:"center", gap:6, cursor:"pointer", marginBottom:10,
                      padding:"6px 8px", borderRadius:10, background:ditarik?T.red+"22":T.gray100 }}>
                      <input type="checkbox" checked={ditarik}
                        onChange={e=>{
                          const val = e.target.checked;
                          f(`ditarik_${p.id}`, val);
                          if (val) f(`stok_${p.id}`, 0); // Ditarik → Stok Awal otomatis 0
                        }} />
                      <span style={{ fontSize:11, fontWeight:700, color:ditarik?T.red:T.gray600, display:"inline-flex", alignItems:"center", gap:4 }}><Icon.arrowDown size={11} strokeWidth={2}/>Produk ditarik dari toko ini</span>
                    </label>
                    <div style={{ marginBottom:8 }}>
                      <div style={{ fontSize:11, color:T.gray500, marginBottom:3 }}>Stok Awal</div>
                      <input type="number" value={nilaiInput(form[`stok_${p.id}`])} placeholder="-" disabled={ditarik}
                        onChange={e=>f(`stok_${p.id}`,e.target.value)} min={0}
                        style={{ width:"100%", padding:"6px 10px", border:`1.5px solid ${T.gray200}`,
                          borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box",
                          background:ditarik?T.gray100:T.white, opacity:ditarik?0.6:1 }} />
                    </div>
                    <div style={{ marginBottom:8 }}>
                      <div style={{ fontSize:11, color:T.gray500, marginBottom:3 }}>Terjual</div>
                      <input type="number" value={nilaiInput(form[`terjual_${p.id}`])} placeholder="-"
                        onChange={e=>f(`terjual_${p.id}`,e.target.value)} min={0}
                        style={{ width:"100%", padding:"6px 10px", border:`1.5px solid ${terjual>0?T.green:T.gray200}`,
                          borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
                    </div>
                    <div style={{ marginBottom:8 }}>
                      <div style={{ fontSize:11, color:T.gold, marginBottom:3, display:"flex", alignItems:"center", gap:4 }}><Icon.gift size={12} strokeWidth={2}/> Bonus Produk (pcs)</div>
                      <input type="number" value={nilaiInput(form[`bonusInput_${p.id}`])} placeholder="-"
                        onChange={e=>f(`bonusInput_${p.id}`,e.target.value)} min={0}
                        style={{ width:"100%", padding:"6px 10px", border:`1.5px solid ${T.gold}44`,
                          borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box", background:T.goldLt }} />
                    </div>
                    {bonusPcs>0 && (
                      <div style={{ fontSize:11, color:T.gold, marginTop:6, fontWeight:700 }}>
                        <Icon.gift size={12} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:4}}/>{bonusPcs} pcs bonus diberikan
                      </div>
                    )}
                    <div style={{ marginBottom:4 }}>
                      <div style={{ fontSize:11, color:T.red, marginBottom:3 }}>Produk Rusak (pcs)</div>
                      <input type="number" value={nilaiInput(form[`rusak_${p.id}`])} placeholder="-"
                        onChange={e=>f(`rusak_${p.id}`,e.target.value)} min={0}
                        style={{ width:"100%", padding:"6px 10px", border:`1.5px solid ${T.gray200}`,
                          borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
                    </div>
                  </div>
                );
              })}
            </div>
            {!selToko && <div style={{ fontSize:12, color:T.gray400 }}>Pilih toko dulu untuk menampilkan produknya.</div>}
            {produkBelumDititip.length > 0 && (
              <div style={{ display:"flex", flexWrap:"wrap", gap:6, alignItems:"center", marginTop:10 }}>
                <span style={{ fontSize:11, color:T.gray500 }}>Tambah produk yang baru dititip:</span>
                {produkBelumDititip.map(p => (
                  <Btn key={p.id} size="sm" variant="secondary" onClick={()=>setProdukTambahan(x=>[...x, p.id])}>+ {p.nama}</Btn>
                ))}
              </div>
            )}
          </div>

          {/* Produk rusak: dibayar atau tidak. Admin/Manajer menetapkan langsung; Sales hanya bila diberi izin
              (pengguna.bolehTentukanRusak) dan itu berupa pengajuan yang ditinjau di banner persetujuan. */}
          {(() => {
            const pcsRusak = totalPcsRusak(form, produkModal);
            const jenis = tanggunganRusak(form);
            if (pcsRusak <= 0 && jenis === "tidak") return null;
            const nilai = nilaiRusak(form, produkModal);
            const salesBisaPilih = !isManajer && !!bolehTentukanRusak && (modal === "add" || form.status === "menunggu");
            if (!isManajer && !salesBisaPilih) {
              return jenis === "tidak" ? null : (
                <div style={{ fontSize:12, color:T.red, background:"#FEF2F2", borderRadius:10, padding:"8px 12px", marginBottom:14 }}>
                  {"Produk rusak ditetapkan oleh Admin/Manajer:"}{" "}<b>{(TANGGUNGAN_RUSAK[jenis].label)}</b>.
                </div>
              );
            }
            return (
              <div style={{ background:"#FEF2F2", border:`1.5px solid ${T.red}`, borderRadius:12, padding:"10px 14px", marginBottom:14 }}>
                <div style={{ fontSize:12, fontWeight:700, color:T.red, marginBottom:6 }}>
                  {"Produk Rusak"}: {fmt(pcsRusak)} pcs · {"nilai"} {fmtRp(nilai)}
                </div>
                {Object.entries(TANGGUNGAN_RUSAK).map(([kode, info]) => (
                  <label key={kode} style={{ display:"flex", alignItems:"center", gap:8, fontSize:13, color:T.gray800, padding:"3px 0", cursor:"pointer" }}>
                    <input type="radio" name="rusakTanggungan" checked={jenis===kode} onChange={()=>f("rusakTanggungan", kode)} />
                    <span>{(info.label)}{kode !== "tidak" && nilai > 0 ? ` — ${fmtRp(nilai)} ${(kode === "toko" ? "jadi piutang toko" : "jadi piutang sales")}` : ""}</span>
                  </label>
                ))}
                <div style={{ fontSize:11, color:T.gray600, marginTop:4 }}>
                  {isManajer
                    ? "Bila dibayar, nilainya (pcs rusak × harga produk) otomatis tercatat di Hutang/Piutang dan jurnal."
                    : "Pilihanmu diajukan ke Admin/Manajer dan muncul di banner persetujuan. Bila disetujui, nilainya (pcs rusak × harga produk) tercatat di Hutang/Piutang dan jurnal. Entri tidak disetujui otomatis."}
                </div>
              </div>
            );
          })()}

          {/* Revenue & Bonus estimasi */}
          <div style={{ background:T.goldLt, borderRadius:10, padding:"12px 14px", marginBottom:16, fontSize:13 }}>
            <div style={{ display:"flex", justifyContent:"space-between" }}>
              <span><b style={{ color:T.gold }}>Estimasi Revenue:</b></span>
              <span style={{ fontWeight:800, color:T.gold }}>
                {fmtRp(produkAktif.reduce((s,p)=>s+(Number(form[`terjual_${p.id}`])||0)*(p.harga||0),0))}
              </span>
            </div>
            <div style={{ display:"flex", justifyContent:"space-between", marginTop:4 }}>
              <span><b style={{ color:T.orange }}>Total Bonus Produk:</b></span>
              <span style={{ fontWeight:800, color:T.orange }}>
                {fmt(produkModal.reduce((s,p)=>s+(Number(form[`bonusInput_${p.id}`])||0),0))} pcs
              </span>
            </div>
          </div>

          {/* ✅ BARU: Nominal uang yang benar-benar disetor toko saat kunjungan
              ini. Kasus nyata: toko terjual 3 pcs @Rp8.000 = Rp24.000, tapi
              pemilik toko baru bisa bayar Rp10.000 (bukan kelipatan harga
              produk) — sisanya jadi piutang toko yang dibayar belakangan.
              Sengaja field TERPISAH dari "Terjual" (bukan mengubah rumus
              Estimasi Revenue itu sendiri) — jumlah pcs terjual tetap harus
              mencerminkan barang yang BENAR-BENAR keluar dari toko itu untuk
              akurasi stok, terlepas dari berapa yang sudah dibayar tunai. */}
          {adaTerjual && (() => {
            const estimasiRevenue = produkAktif.reduce((s,p)=>s+(Number(form[`terjual_${p.id}`])||0)*(p.harga||0),0);
            const nominalIsi = form.nominalDisetor==="" || form.nominalDisetor==null ? null : Number(form.nominalDisetor)||0;
            const selisih = nominalIsi==null ? null : estimasiRevenue - nominalIsi;
            return (
              <div style={{ marginBottom:16, padding:"12px 14px", border:`1.5px solid ${T.gray200}`, borderRadius:10 }}>
                <div style={{ fontSize:12, fontWeight:700, color:T.gray600, marginBottom:8, display:"flex", alignItems:"center", gap:5 }}>
                  <Icon.wallet size={13} strokeWidth={2}/> Setoran Uang dari Toko
                </div>
                <div style={{ fontSize:11, color:T.gray400, marginBottom:8 }}>
                  Kosongkan kalau setoran sudah pas sesuai Estimasi Revenue di atas. Isi kalau
                  toko cuma bayar SEBAGIAN (mis. belum kelipatan harga produk) — sisanya akan
                  tercatat sebagai piutang toko untuk kunjungan ini.
                </div>
                <div style={{ marginBottom:8 }}>
                  <div style={{ fontSize:11, color:T.gray500, marginBottom:3 }}>Nominal Disetor (Rp)</div>
                  <input type="number" value={form.nominalDisetor} min={0}
                    onChange={e=>f("nominalDisetor", e.target.value)}
                    placeholder={`cth: 10000 (kosongkan jika pas ${fmtRp(estimasiRevenue)})`}
                    style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                      borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
                </div>
                {selisih!==null && selisih>0 && (
                  <div style={{ background:T.orangeLt, color:T.orange, borderRadius:10, padding:"8px 10px",
                    fontSize:12, fontWeight:700, marginBottom:8, display:"flex", alignItems:"center", gap:6 }}>
                    <Icon.warning size={13} strokeWidth={2}/> Piutang toko kunjungan ini: {fmtRp(selisih)}
                  </div>
                )}
                {/* ✅ BARU: begitu tersimpan (khusus lewat jalur Admin/Manajer —
                    langsung, atau approve pengajuan Sales), selisih setoran
                    otomatis tercatat sebagai Piutang di modul Neraca
                    Keuangan → Hutang/Piutang, supaya bisa ditagih & dilunasi
                    dari sana. Indikator ini cuma penanda visual, tidak
                    mengubah apa pun sendiri. */}
                {form.piutangId && (
                  <div style={{ background:T.greenLt, color:T.green, borderRadius:10, padding:"8px 10px",
                    fontSize:11.5, fontWeight:600, marginBottom:8, display:"flex", alignItems:"center", gap:6 }}>
                    <Icon.checkCircle size={13} strokeWidth={2}/> Sudah tercatat sebagai Piutang di Neraca Keuangan — bisa dilunasi dari sana.
                  </div>
                )}
                {selisih!==null && selisih<0 && (
                  <div style={{ background:T.blueLt, color:T.gray700, borderRadius:10, padding:"8px 10px",
                    fontSize:12, fontWeight:700, marginBottom:8 }}>
                    Setoran melebihi estimasi Rp{fmt(Math.abs(selisih))} (kalau ini pembayaran sisa kunjungan lalu, isi di kolom Tagihan Lama di bawah, bukan di sini) — cek kembali kalau bukan salah ketik.
                  </div>
                )}
                <Input label="Keterangan Setoran (opsional)" value={form.keteranganSetoran||""}
                  onChange={v=>f("keteranganSetoran", v)} type="textarea"
                  placeholder="cth: baru bayar Rp10.000 dari Rp24.000, sisanya dilunasi kunjungan berikutnya" />
              </div>
            );
          })()}

          {/* BARU: Sales yang melapor + Tagihan Lama Diterima (uang untuk melunasi piutang
              kunjungan SEBELUMNYA). Selalu tampil — toko bisa saja hanya membayar sisa lama
              tanpa ada penjualan baru. Otomatis mengurangi saldo piutang toko di Hutang/Piutang. */}
          <div style={{ marginBottom:16, padding:"12px 14px", border:`1.5px solid ${T.gray200}`, borderRadius:10 }}>
            <div style={{ fontSize:12, fontWeight:700, color:T.gray600, marginBottom:8, display:"flex", alignItems:"center", gap:5 }}>
              <Icon.wallet size={13} strokeWidth={2}/> Laporan Sales & Tagihan Lama
            </div>
            <div style={{ marginBottom:10 }}>
              <div style={{ fontSize:11, color:T.gray500, marginBottom:3 }}>Sales Pelapor (opsional)</div>
              <input list="gw-sales-pelapor" value={form.salesPelapor||""}
                onChange={e=>{ salesManualRef.current = true; f("salesPelapor", e.target.value); }}
                placeholder="Terisi otomatis sesuai wilayah — bisa diubah"
                style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                  borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
              <datalist id="gw-sales-pelapor">
                {salesOptsModal.map(n => <option key={n} value={n} />)}
              </datalist>
            </div>
            {(() => {
              const rp = ringkasPiutangToko(ctxTagihan(), form.tokoId, form.id, form.alokasiTagihanLama);
              const tl = form.tagihanLama==="" || form.tagihanLama==null ? 0 : Number(form.tagihanLama)||0;
              const teralokasi = (form.alokasiTagihanLama||[]).reduce((sum,a)=>sum+(Number(a.jumlah)||0),0);
              return (
                <>
                  <div style={{ fontSize:11, color:T.gray400, marginBottom:8 }}>
                    Isi kalau Sales menagih sisa piutang kunjungan SEBELUMNYA. Nominal ini otomatis mengurangi
                    saldo piutang toko di Hutang/Piutang (paling lama dulu). Piutang toko ini yang masih berjalan:{" "}
                    <b>{form.tokoId ? `${fmtRp(rp.total)} (${rp.jumlah} catatan)` : "pilih toko dulu"}</b>
                  </div>
                  <div style={{ fontSize:11, color:T.gray500, marginBottom:3 }}>Tagihan Lama Diterima (Rp)</div>
                  <input type="number" min={0} value={form.tagihanLama ?? ""}
                    onChange={e=>f("tagihanLama", e.target.value)}
                    placeholder="cth: 92000 (kosongkan kalau tidak ada)"
                    style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                      borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
                  {tl > 0 && form.tokoId && tl > rp.total && (
                    <div style={{ background:T.orangeLt, color:T.orange, borderRadius:10, padding:"8px 10px",
                      fontSize:12, fontWeight:700, marginTop:8 }}>
                      Melebihi piutang toko yang masih berjalan ({fmtRp(rp.total)}). Selisihnya tidak mengurangi piutang mana pun.
                    </div>
                  )}
                  {teralokasi > 0 && (
                    <div style={{ background:T.greenLt, color:T.green, borderRadius:10, padding:"8px 10px",
                      fontSize:11.5, fontWeight:600, marginTop:8 }}>
                      Tersimpan: {fmtRp(teralokasi)} sudah mengurangi piutang toko ini. Mengubah angka di atas akan menyesuaikan ulang otomatis.
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <FotoKunjunganInput wajib={!!harusFoto && modal==="add"} draft={fotoDraft} setDraft={setFotoDraft} record={modal==="edit" ? form : null} kontrolId={modal==="edit" ? form.id : ""} />

          {/* Status kunjungan: selalu tampil.
               - Saat tidak ada penjualan → WAJIB dipilih
               - Saat ada penjualan       → OPSIONAL (untuk catatan tambahan)
               Posisi: paling bawah form, setelah Foto Kunjungan, sebelum tombol Batal/Simpan. */}
          <div style={{ marginTop:16, marginBottom:14 }}>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:8, flexWrap:"wrap" }}>
              <div style={{ fontSize:12, fontWeight:600, color:T.gray600 }}>Status Kunjungan</div>
              {!adaTerjual
                ? <Badge color={T.orange} bg={T.orangeLt}><Icon.warning size={10} strokeWidth={2} style={{verticalAlign:"-1px", marginRight:2}}/>Wajib diisi — tidak ada penjualan</Badge>
                : <Badge color={T.gray400} bg={T.gray100}>Opsional — untuk catatan tambahan</Badge>
              }
            </div>

            {infoStatusOtomatis && (
              <div style={{ marginBottom:8, padding:"8px 12px", borderRadius:10, background:T.greenLt, border:`1px solid ${T.green}`,
                fontSize:12, color:T.green, fontWeight:600 }}>
                {infoStatusOtomatis}
              </div>
            )}

            {/* Saat ada penjualan: tombol "Tidak perlu catatan" sebagai default */}
            {adaTerjual && (
              <div style={{ marginBottom:8 }}>
                <label style={{ display:"inline-flex", alignItems:"center", gap:8, padding:"8px 14px",
                  border:`2px solid ${catatanSt==="" ? T.green : T.gray200}`,
                  borderRadius:10, cursor:"pointer",
                  background:catatanSt==="" ? T.greenLt : T.white }}>
                  <input type="radio" name="catatanStatus" value="" checked={catatanSt===""}
                    onChange={()=>{ f("catatanStatus",""); f("catatan",""); }}
                    style={{ accentColor:T.green }} />
                  <span style={{ fontSize:12, fontWeight:600, color:T.green, display:"inline-flex", alignItems:"center", gap:4 }}><Icon.checkCircle size={13} strokeWidth={2}/>Terjual — tanpa catatan tambahan</span>
                </label>
              </div>
            )}

            <div className="gw-grid3" style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8 }}>
              {Object.entries(CATATAN_STATUS).filter(([k])=>k!=="manual").map(([key, cs]) => (
                <label key={key} style={{ display:"flex", alignItems:"center", gap:8, padding:"10px 12px",
                  border:`2px solid ${catatanSt===key ? cs.border : T.gray200}`,
                  borderRadius:10, cursor:"pointer", background:catatanSt===key ? cs.bg : T.white }}>
                  <input type="radio" name="catatanStatus" value={key} checked={catatanSt===key}
                    onChange={()=>f("catatanStatus",key)} style={{ accentColor:cs.color }} />
                  <span style={{ fontSize:12, fontWeight:600, color:cs.color }}>{cs.label}</span>
                </label>
              ))}
              <label style={{ display:"flex", alignItems:"center", gap:8, padding:"10px 12px",
                border:`2px solid ${catatanSt==="manual" ? T.gray400 : T.gray200}`,
                borderRadius:10, cursor:"pointer", background:catatanSt==="manual" ? T.gray100 : T.white }}>
                <input type="radio" name="catatanStatus" value="manual" checked={catatanSt==="manual"}
                  onChange={()=>f("catatanStatus","manual")} />
                <span style={{ fontSize:12, fontWeight:600, color:T.gray600, display:"inline-flex", alignItems:"center", gap:4 }}><Icon.note size={13} strokeWidth={2}/>Isi Manual</span>
              </label>
            </div>

            {/* ✅ Toko berstatus Bermasalah WAJIB diberi kolom Keterangan —
                 sebelumnya kolom ini cuma muncul kalau adaTerjual true,
                 padahal Bermasalah justru paling sering terjadi TANPA ada
                 penjualan sama sekali, jadi kolomnya malah hilang tepat saat
                 paling dibutuhkan. */}
            {/* ✅ FIX (diminta user): sebelumnya kolom Keterangan di sini
                 CUMA muncul kalau admin/sales memilih status selain
                 "Terjual — tanpa catatan tambahan" (mis. harus pindah ke
                 "Isi Manual" dulu) — padahal kunjungan dengan penjualan
                 NORMAL pun kadang perlu catatan (mis. kasus setoran
                 sebagian di atas, atau catatan lain). Sekarang kolom ini
                 SELALU muncul begitu ada penjualan (adaTerjual), apa pun
                 status yang dipilih — tetap OPSIONAL, tidak wajib diisi,
                 supaya alur "Terjual tanpa catatan" yang sudah biasa
                 dipakai tidak berubah kalau memang tidak ada yang perlu
                 dicatat. Kolom Bermasalah/Manual WAJIB tetap seperti semula. */}
            {(catatanSt==="manual" || catatanSt==="masalah" || adaTerjual) && (
              <div style={{ marginTop:10 }}>
                <Input label={catatanSt==="masalah" ? "Keterangan (wajib diisi)" : catatanSt==="manual" ? "Catatan" : "Catatan Tambahan (opsional)"}
                  value={form.catatan||""} onChange={v=>f("catatan",v)} type="textarea"
                  placeholder={catatanSt==="masalah"
                    ? "Jelaskan masalah yang ditemukan di toko ini..."
                    : catatanSt==="manual"
                    ? "Tulis catatan bebas..."
                    : "Tambahkan keterangan jika perlu..."} />
              </div>
            )}
          </div>


          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Batal</Btn>
            <Btn onClick={()=>{ if (modal==="add" && !cekFotoWajib()) return; denganLokasi(submitRef, harusLokasi && modal==="add"); }} disabled={mencariLokasi}>{mencariLokasi ? "Mengambil lokasi…" : modal==="add"?"Simpan":"Update"}</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
//  DASHBOARD
// ─────────────────────────────────────────────

// ✅ PERFORMA: lihat komentar di Dashboard.jsx untuk alasan React.memo di sini.
// TabKontrol adalah tab terbesar (3.500+ baris) — paling banyak diuntungkan
// dari memo ini karena paling berat untuk di-render ulang tanpa perlu.
export const TabKontrol = React.memo(TabKontrolImpl);
