import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Btn, Card, ExportMenu, InputTeks, StatCard, Table } from "../../components/ui";
import { Dashboard } from "../../features/dashboard/Dashboard";
import { TabKontrol } from "../../features/kontrol/TabKontrol";
import { autoUpgradeBaruToAktif } from "../../lib/dataHelpers";
import { fmt, fmtRp, naturalCompare, sortProdukByUrutan, fmtDash, fmtRpDash, tglLokal } from "../../lib/format";
import { computeSiklusSegmentsPerWilayah, statusTokoPadaTanggal } from "../../lib/dataHelpers";
import { CATATAN_STATUS, T } from "../../theme/tokens";
import { BannerTahunBelumDimuat } from "../../components/BannerTahunBelumDimuat";
import { namaWilayah } from "../../lib/wilayahAkses";
import { usePersistedState } from "../../hooks/usePersistedState";
import { Icon, StatusDot } from "../../theme/icons.jsx";
import { ringkasanUangKontrol } from "../../lib/tagihanLamaHelpers";
import { ringkasSisaPiutang } from "../../lib/piutangLokasi";
import { hitungRankingToko, batasPeriodeRanking, labelPeriodeRanking } from "../../lib/rankingToko";

function TabRekapImpl({ db, analytics, salesWilayahIds, addRecord, updateRecord, deleteRecord, save, isManajer, dataStillSyncing, archivedKontrolYears, tahunBelumDimuat, onMuatTahun,
  postJurnal, voidJurnal, createdBy, harusLokasi, harusFoto, bolehFotoToko, bolehTambahToko, bolehTentukanRusak, tanpaPersetujuan, loadedKontrolYears, availableKontrolYears }) {
  const isSalesRestricted = Array.isArray(salesWilayahIds); // null = Admin/Manajer (semua wilayah)
  const bolehWilayah = useCallback(
    (wilayahId) => !isSalesRestricted || salesWilayahIds.includes(wilayahId),
    [isSalesRestricted, salesWilayahIds]);
  const wilayahDefault = isSalesRestricted && salesWilayahIds.length === 1 ? salesWilayahIds[0] : "";
  const bisaPilihWilayah = !isSalesRestricted || salesWilayahIds.length > 1;
  // ✅ Cari Toko: cek cepat kalau curiga ada kesalahan input kontrol, lalu
  // langsung koreksi tanpa pindah ke Tab Kontrol — cukup ketik nama/kode toko
  // di sini, panel akan menampilkan Tab Kontrol (fitur & hak akses yang sama
  // persis) yang sudah otomatis tersaring ke toko tsb.
  // ✅ PERSISTEN: semua filter/pencarian & sub-mode di bawah ini disimpan ke
  // localStorage supaya tetap sama setelah refresh / app dibuka ulang.
  const [cariTokoQuery, setCariTokoQuery] = usePersistedState("rekap.cariTokoQuery", "");
  const [mode, setMode] = usePersistedState("rekap.mode", "bulanan"); // harian | bulanan | kuartal | tahunan
  const [filterWilayah, setFilterWilayah] = usePersistedState("rekap.filterWilayah", wilayahDefault); // "" = semua
  const [filterBulan, setFilterBulan] = usePersistedState("rekap.filterBulan", () => tglLokal().slice(0,7));
  const [filterTahun, setFilterTahun] = usePersistedState("rekap.filterTahun", () => String(new Date().getFullYear()));
  const [filterKuartal, setFilterKuartal] = usePersistedState("rekap.filterKuartal", "1"); // "1"|"2"|"3"|"4"
  const [filterTanggal, setFilterTanggal] = usePersistedState("rekap.filterTanggal", () => tglLokal());
  const [filterRute, setFilterRute] = usePersistedState("rekap.filterRute", ""); // untuk harian
  const [rankingScope, setRankingScope] = usePersistedState("rekap.rankingScope", "semua"); // 3bulan | 6bulan | tahunIni | semua | custom
  const [rankingSortBy, setRankingSortBy] = usePersistedState("rekap.rankingSortBy", "terjual"); // terjual | revenue | kunjungan
  const [rankingSortDir, setRankingSortDir] = usePersistedState("rekap.rankingSortDir", "desc"); // desc (tertinggi) | asc (terendah)
  // ✅ Filter Ranking Toko (kunjungan & penjualan) — menilai toko yang tidak ada penjualan
  // sama sekali dalam rentang waktu terpilih, atau yang paling banyak penjualannya.
  const [rankingDari, setRankingDari] = usePersistedState("rekap.rankingDari", "");     // rentang custom
  const [rankingSampai, setRankingSampai] = usePersistedState("rekap.rankingSampai", "");
  const [rankingKunjunganOp, setRankingKunjunganOp] = usePersistedState("rekap.rankingKunjunganOp", "semua"); // semua | tepat | min | maks
  const [rankingKunjunganN, setRankingKunjunganN] = usePersistedState("rekap.rankingKunjunganN", "3");
  const [rankingPenjualanOp, setRankingPenjualanOp] = usePersistedState("rekap.rankingPenjualanOp", "semua"); // semua | nol | ada | min | maks
  const [rankingPenjualanN, setRankingPenjualanN] = usePersistedState("rekap.rankingPenjualanN", "10");
  const [rankingHitung, setRankingHitung] = usePersistedState("rekap.rankingHitung", "semua"); // semua | buka
  const [rankingSertakanNol, setRankingSertakanNol] = usePersistedState("rekap.rankingSertakanNol", false);

  // ─── Rekap Siklus per Wilayah ───
  // Untuk kasus kontrol yang mulai pertengahan bulan & berakhir awal bulan
  // berikutnya (tidak pas batas kalender), supaya progres 1 wilayah tetap
  // bisa dipantau utuh dari rute pertama sampai rute terakhir dalam 1
  // putaran, bukan terpotong batas bulan.
  const [filterSiklusWilayahs, setFilterSiklusWilayahs] = usePersistedState("rekap.filterSiklusWilayahs", isSalesRestricted?salesWilayahIds:[]);
  // ✅ Rentang tanggal siklus PER WILAYAH — bukan 1 rentang global untuk
  // semua wilayah yang digabung. Format: { [wilayahId]: { start, end } }.
  // Alasan: kalau 2+ wilayah digabung tapi jumlah/kecepatan siklusnya beda
  // (mis. wilayah rute pendek sudah 2x siklus, wilayah rute panjang +
  // ada libur baru 1x siklus dalam rentang tanggal yang sama), 1 rentang
  // tanggal global akan salah "menyedot" siklus ke-2 wilayah yang lebih
  // cepat padahal hanya siklus ke-1-nya yang mau digabung. Dengan map
  // per-wilayah, tiap wilayah bisa pilih siklus (dan tanggalnya) sendiri.
  const [filterSiklusRanges, setFilterSiklusRanges] = usePersistedState("rekap.filterSiklusRanges", {});

  // ─── Perputaran Stok (Terjual ÷ Stok Beredar saat ini) ───
  // Pakai ulang filterBulan/filterKuartal/filterTahun yang sama dengan mode
  // Bulanan/Kuartal/Tahunan — tinggal pilih tipe periodenya di sini.
  const [perputaranPeriodeType, setPerputaranPeriodeType] = usePersistedState("rekap.perputaranPeriodeType", "bulanan"); // bulanan|kuartal|tahunan

  // ✅ Nilai tersimpan bisa "sisa" sesi Admin di perangkat yang sama, atau wilayah Sales baru
  // diubah Admin — kembalikan pilihan ke dalam wilayah tugasnya (datanya sendiri sudah disaring).
  useEffect(() => {
    if (!isSalesRestricted) return;
    if (wilayahDefault ? filterWilayah !== wilayahDefault : (filterWilayah && !bolehWilayah(filterWilayah))) {
      setFilterWilayah(wilayahDefault);
      setFilterRute("");
    }
    const boleh = filterSiklusWilayahs.filter(bolehWilayah);
    if (wilayahDefault || !boleh.length) {
      if (boleh.join() !== salesWilayahIds.join()) setFilterSiklusWilayahs(salesWilayahIds);
    } else if (boleh.length !== filterSiklusWilayahs.length) {
      setFilterSiklusWilayahs(boleh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSalesRestricted, salesWilayahIds]);

  // Data yang boleh dilihat (Admin/Manajer: semuanya).
  const ruteScope = useMemo(() => (db.rute||[]).filter(r => bolehWilayah(r.wilayahId)), [db.rute, bolehWilayah]);
  const tokoScope = useMemo(() => {
    if (!isSalesRestricted) return db.toko||[];
    const ids = new Set(ruteScope.map(r => r.id));
    return (db.toko||[]).filter(t => ids.has(t.ruteId));
  }, [db.toko, ruteScope, isSalesRestricted]);
  const luarScope = useMemo(
    () => (analytics.penjualanLuar||[]).filter(pl => bolehWilayah(pl.wilayahId)),
    [analytics.penjualanLuar, bolehWilayah]);

  const produkAktif = useMemo(() => sortProdukByUrutan((db.produk||[]).filter(p=>p.aktif!==false)), [db.produk]);
  const wilayahOpts = (db.wilayah||[]).filter(w=>bolehWilayah(w.id)).map(w=>({ value:w.id, label:w.nama }));
  const ruteOpts = useMemo(() => {
    const rutes = filterWilayah
      ? ruteScope.filter(r=>r.wilayahId===filterWilayah)
      : ruteScope;
    // Urutkan alami (BKLU1, BKLU2, ..., BKLU14 — bukan urutan input asli
    // atau abjad teks biasa yang salah taruh BKLU10 sebelum BKLU2).
    return [...rutes].sort((a,b)=>naturalCompare(a.nama, b.nama)).map(r=>({ value:r.id, label:r.nama }));
  }, [ruteScope, filterWilayah]);

  const tahunList = useMemo(() => {
    const years = new Set();
    (db.kontrol||[]).forEach(k => { if(k.tanggal) years.add(k.tanggal.slice(0,4)); });
    const cur = String(new Date().getFullYear());
    years.add(cur);
    // Tahun yang ada di cloud tapi belum dimuat tetap bisa dipilih (banner menawarkan memuatnya).
    const belum = new Set((tahunBelumDimuat || []).map(String));
    belum.forEach(y => years.add(y));
    return [...years].sort().reverse().map(y=>({ value:y, label: belum.has(y) && !(db.kontrol||[]).some(k => k.tanggal?.startsWith(y)) ? `${y} (belum dimuat)` : y }));
  }, [db.kontrol, tahunBelumDimuat]);

  // Enrich kontrol dengan info wilayah/rute
  const enrichKontrol = useMemo(
    () => isSalesRestricted ? analytics.kontrol.filter(k => bolehWilayah(k.wilayahId)) : analytics.kontrol,
    [analytics.kontrol, isSalesRestricted, bolehWilayah]);

  // ✅ Pecah SELURUH histori tanggal kontrol jadi beberapa SEGMEN SIKLUS
  // (putaran) terpisah, PER WILAYAH — pakai algoritma & konstanta yang SAMA
  // dengan TabKontrol.jsx (lib/dataHelpers.js → computeSiklusSegmentsPerWilayah,
  // konstanta SIKLUS_GAP_DAYS). Dihitung untuk SEMUA wilayah (bukan cuma
  // yang lagi dipilih) supaya begitu sebuah wilayah ditambahkan ke
  // filterSiklusWilayahs, daftar siklusnya langsung tersedia.
  // ✅ db.rute dikirim sebagai acuan jumlah rute PER WILAYAH (dari Master
  // Rute) — dipakai computeSiklusSegmentsPerWilayah untuk tahu kapan
  // "rute terakhir" suatu wilayah sudah kebagian giliran (putaran lengkap),
  // supaya kunjungan susulan (toko tutup, dikontrol lagi 1-3 hari
  // kemudian) tetap dianggap 1 siklus, sementara toko yang benar-benar
  // masuk siklus berikutnya (jeda >1 minggu sejak rute terakhir selesai)
  // tetap terdeteksi sebagai siklus baru.
  const siklusSegmentsPerWilayahAll = useMemo(
    () => computeSiklusSegmentsPerWilayah(enrichKontrol, db.rute),
    [enrichKontrol, db.rute]
  );

  // Auto-isi rentang tanggal siklus TERBARU (segmen paling akhir/terkini)
  // begitu sebuah wilayah ditambahkan ke filterSiklusWilayahs dan belum
  // punya rentang tersimpan — tetap bisa diganti manual sesudahnya (geser
  // tanggal langsung, atau pilih chip "Siklus ke-N" lain) lewat filter panel.
  // Wilayah yang sudah punya rentang tersimpan (baik dari sesi sebelumnya
  // atau baru saja dipilih manual) TIDAK ditimpa ulang di sini.
  useEffect(() => {
    setFilterSiklusRanges(prev => {
      let changed = false;
      const next = { ...prev };
      filterSiklusWilayahs.forEach(wilId => {
        if (!next[wilId]) {
          const segs = siklusSegmentsPerWilayahAll[wilId];
          if (segs && segs.length) {
            const latest = segs[segs.length - 1];
            next[wilId] = { start: latest.start, end: latest.end };
            changed = true;
          }
        }
      });
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterSiklusWilayahs.join(","), siklusSegmentsPerWilayahAll]);

  // Rentang gabungan (min tanggal mulai s/d max tanggal selesai) dari semua
  // wilayah terpilih — dipakai HANYA untuk hal yang butuh 1 angka ringkas
  // (judul, nama file ekspor, cek overlap tahun terarsip). Penyaringan baris
  // data sesungguhnya (rekapSiklus, siklusTokoSummary di bawah) TETAP pakai
  // rentang PER WILAYAH masing-masing dari filterSiklusRanges, bukan ini.
  const siklusCombinedRange = useMemo(() => {
    const ranges = filterSiklusWilayahs.map(id => filterSiklusRanges[id]).filter(Boolean);
    if (!ranges.length) return null;
    return {
      start: ranges.reduce((m, r) => (r.start < m ? r.start : m), ranges[0].start),
      end: ranges.reduce((m, r) => (r.end > m ? r.end : m), ranges[0].end),
    };
  }, [filterSiklusWilayahs, filterSiklusRanges]);

  // ─── Helper untuk panel filter: ubah rentang siklus 1 wilayah ───
  function updateSiklusRangeField(wilId, field, value) {
    setFilterSiklusRanges(prev => ({ ...prev, [wilId]: { ...(prev[wilId] || {}), [field]: value } }));
  }
  function selectSiklusSegment(wilId, seg) {
    setFilterSiklusRanges(prev => ({ ...prev, [wilId]: { start: seg.start, end: seg.end } }));
  }
  function resetAllSiklusRangesToLatest() {
    setFilterSiklusRanges(prev => {
      const next = { ...prev };
      filterSiklusWilayahs.forEach(wilId => {
        const segs = siklusSegmentsPerWilayahAll[wilId];
        if (segs && segs.length) {
          const latest = segs[segs.length - 1];
          next[wilId] = { start: latest.start, end: latest.end };
        }
      });
      return next;
    });
  }

  // (Urutan alami rute BKLU1..BKLU14 dsb sekarang pakai naturalCompare()
  // yang sudah tersedia secara global — konsisten dengan urutan di Master
  // Toko, Master Rute, dan dropdown filter rute lainnya.)

  // Tahun-tahun terarsip (dipindah ke Google Drive & dihapus dari RTDB) yang
  // OVERLAP dengan periode aktif yang sedang dipilih admin. Mode Kuartal &
  // Tahunan aman (dropdown "Tahun" dibangun dari db.kontrol yang termuat,
  // jadi tahun terarsip otomatis hilang dari pilihan) — tapi mode Harian,
  // Bulanan, Siklus Wilayah, dan Perputaran Stok (submode Bulanan) pakai
  // input tanggal bebas, jadi admin masih bisa memilih tanggal yang jatuh
  // di tahun yang sudah diarsipkan → rekap tampil kosong tanpa penjelasan.
  // Tahun yang disentuh periode aktif (dipakai banner arsip & banner "belum dimuat").
  const tahunPeriodeRekap = useMemo(() => {
    const tahunSet = new Set();
    if ((mode === "kuartal" || mode === "tahunan") && filterTahun) tahunSet.add(String(filterTahun));
    if (mode === "harian" && filterTanggal) tahunSet.add(filterTanggal.slice(0,4));
    if (mode === "bulanan" && filterBulan) tahunSet.add(filterBulan.slice(0,4));
    if (mode === "siklus" && siklusCombinedRange) {
      let y = Number(siklusCombinedRange.start.slice(0,4));
      const yEnd = Number(siklusCombinedRange.end.slice(0,4));
      for (; y <= yEnd; y++) tahunSet.add(String(y));
    }
    if (mode === "perputaran" && perputaranPeriodeType === "bulanan" && filterBulan) tahunSet.add(filterBulan.slice(0,4));
    return tahunSet;
  }, [mode, filterTanggal, filterBulan, filterTahun, siklusCombinedRange, perputaranPeriodeType]);
  const periodeArsipOverlapRekap = useMemo(
    () => (archivedKontrolYears || []).filter(y => tahunPeriodeRekap.has(y)), [archivedKontrolYears, tahunPeriodeRekap]);
  const periodeBelumDimuatRekap = useMemo(
    () => (tahunBelumDimuat || []).filter(y => tahunPeriodeRekap.has(y)), [tahunBelumDimuat, tahunPeriodeRekap]);

  // ─── HELPER: agregasi produk per entri kontrol ───
  function sumProduk(rows) {
    const res = {};
    produkAktif.forEach(p => {
      res[`stok_${p.id}`] = rows.reduce((s,k)=>s+(k[`stok_${p.id}`]||0), 0);
      res[`terjual_${p.id}`] = rows.reduce((s,k)=>s+(k[`terjual_${p.id}`]||0), 0);
      res[`bonus_${p.id}`] = rows.reduce((s,k)=>s+(k[`bonusInput_${p.id}`]!==undefined?Number(k[`bonusInput_${p.id}`]):(p.bonus||0)),0);
      res[`rusak_${p.id}`] = rows.reduce((s,k)=>s+Number(k[`rusak_${p.id}`]||0),0);
    });
    return res;
  }

  // ✅ HELPER: hitung jumlah toko "Toko Tutup" & "Tidak Terjual" dari status
  // kunjungan (catatanStatus) — dipakai di semua mode rekap supaya setiap
  // hasil ekspor (Excel/PDF/JPG) ikut menampilkan keterangan ini, bukan cuma
  // angka Revenue/Terjual saja.
  function hitungStatusKunjungan(rows) {
    return {
      jumlahTutup: rows.filter(k => k.catatanStatus === "tutup").length,
      jumlahTidakTerjual: rows.filter(k => k.catatanStatus === "terjual").length,
      // ✅ BARU: hitung juga kunjungan yang ditandai "Bermasalah" di form
      // Tambah Kontrol, supaya ikut muncul di ekspor (Excel/PDF/JPG) — bukan
      // cuma Toko Tutup & Tidak Terjual seperti sebelumnya.
      jumlahMasalah: rows.filter(k => k.catatanStatus === "masalah").length,
    };
  }

  // ─── HELPER: gabungkan Penjualan Luar Rute yang sudah dikaitkan ke rute
  //     (ruteId terisi sales saat mencatat) ke dalam grup per-rute (byRute)
  //     yang sedang dibangun — supaya revenue & pcs-nya ikut masuk ke rute
  //     yang sebenarnya, bukan cuma nyangkut di baris generik "🛣️ Penjualan
  //     Luar Rute". Entri tanpa ruteId (rute memang tidak diketahui sales)
  //     dikembalikan sebagai "sisa" supaya tetap dibuatkan baris generik
  //     seperti sebelumnya — jadi tidak ada penjualan yang hilang. ───
  function mergeLuarRuteToByRute(byRute, luarRows, ruteFilterId) {
    const sisa = [];
    luarRows.forEach(pl => {
      if (pl.ruteId) {
        if (ruteFilterId && pl.ruteId !== ruteFilterId) return; // di luar cakupan filter rute yang dipilih
        const key = pl.ruteId;
        if (!byRute[key]) {
          const ruteObj = (db.rute||[]).find(r=>r.id===pl.ruteId);
          byRute[key] = { ruteId: pl.ruteId, ruteNama: ruteObj?.nama || pl.ruteNama || "?", wilayahNama: pl.wilayahNama || "-", rows: [] };
        }
        byRute[key].rows.push(pl);
      } else {
        sisa.push(pl);
      }
    });
    return sisa;
  }

  // ─── HELPER: bikin baris "Penjualan Luar Rute" (dipakai di semua mode
  //     rekap — harian/bulanan/kuartal/tahunan — supaya penjualan yang
  //     tidak terikat rute/wilayah tetap kelihatan rinciannya, bukan cuma
  //     nambah ke Total Revenue secara diam-diam). ───
  function luarRuteRow(luarRows, extra) {
    const sp = sumProduk(luarRows);
    return {
      wilayahId: "LUAR_RUTE", ruteId: "LUAR_RUTE",
      wilayahNama: "Penjualan Luar Rute", ruteNama: "Penjualan Luar Rute",
      jumlahKunjungan: luarRows.length, jumlahToko: luarRows.length,
      totalRev: luarRows.reduce((s,k)=>s+k.totalRev,0),
      totalBonus: luarRows.reduce((s,k)=>s+(k.totalBonus||0),0),
      jumlahTutup: 0, jumlahTidakTerjual: 0, jumlahMasalah: 0, // penjualan luar rute tidak punya status kunjungan
      ...sp, detail: luarRows, ...extra,
    };
  }

  // ─── HARIAN PER RUTE ───
  const rekapHarian = useMemo(() => {
    const rows = enrichKontrol.filter(k =>
      k.tanggal === filterTanggal &&
      (!filterWilayah || k.wilayahId === filterWilayah) &&
      (!filterRute || k.ruteId === filterRute)
    );
    // Group by rute
    const byRute = {};
    rows.forEach(k => {
      const key = k.ruteId || "NORUTE";
      if (!byRute[key]) byRute[key] = { ruteId:k.ruteId, ruteNama:k.ruteNama, wilayahNama:k.wilayahNama, rows:[] };
      byRute[key].rows.push(k);
    });
    // ✅ Gabungkan Penjualan Luar Rute yang sudah dikaitkan ke rute (ruteId
    // terisi) ke grup rute yang sesuai. Sisa (ruteId kosong) ditampung untuk
    // jadi baris generik "🛣️ Penjualan Luar Rute" di bawah.
    const luarRowsAll = luarScope.filter(pl =>
      pl.tanggal === filterTanggal && (!filterWilayah || pl.wilayahId === filterWilayah)
    );
    const luarSisa = mergeLuarRuteToByRute(byRute, luarRowsAll, filterRute);
    const hasil = Object.values(byRute).map(g => {
      const sp = sumProduk(g.rows);
      // ✅ Tandai berapa banyak entri Penjualan Luar Rute yang ikut tergabung
      // ke rute ini (jika ada) — luar rute dikenali karena tidak punya tokoId.
      const jumlahLuarRute = g.rows.filter(r=>!r.tokoId).length;
      // ✅ Urutkan detail toko berdasarkan urutan INPUT kontrol (pertama →
      // terakhir), pakai createdAt (timestamp saat sales submit). Ini supaya
      // urutan toko di tabel Rekap Harian cocok dengan urutan foto yang
      // dilaporkan sales di lapangan, jadi admin gampang mencocokkannya satu
      // per satu. Fallback ke perbandingan id (mengandung timestamp juga)
      // untuk entri lama yang mungkin belum punya createdAt.
      const detailUrut = [...g.rows].sort((a,b) =>
        (a.createdAt||0) - (b.createdAt||0) || String(a.id).localeCompare(String(b.id))
      );
      return {
        ...g,
        ruteNama: jumlahLuarRute>0 ? `${g.ruteNama} (+${jumlahLuarRute} luar rute)` : g.ruteNama,
        jumlahToko: g.rows.filter(r=>r.tokoId).length,
        totalRev: g.rows.reduce((s,k)=>s+k.totalRev,0),
        totalBonus: g.rows.reduce((s,k)=>s+(k.totalBonus||0),0),
        ...sp,
        ...hitungStatusKunjungan(g.rows),
        detail: detailUrut,
      };
    });
    // Urutkan alami (BKLU1, BKLU2, ..., BKLU14) supaya rapi seperti mode
    // rekap lain — sebelumnya urutannya ikut urutan input data mentah.
    hasil.sort((a,b)=>naturalCompare(a.ruteNama, b.ruteNama));

    // ✅ Ikutkan Penjualan Luar Rute pada tanggal yang sama sebagai kelompok
    // tersendiri, supaya produk yang terjual di luar rute kontrol tetap
    // terlihat rinciannya di rekap harian — sebelumnya catatan ini cuma
    // menambah ke Total Revenue tanpa rincian produk apa yang terjual.
    // Sekarang penjualan luar rute sudah punya wilayahId, jadi ditampilkan
    // kalau cocok dengan filter wilayah (atau kalau tidak sedang memfilter
    // wilayah sama sekali). Yang sudah punya ruteId sendiri sudah digabung
    // ke grup rute masing-masing di atas (lihat mergeLuarRuteToByRute) —
    // di sini cuma sisa yang ruteId-nya kosong.
    // ✅ Sisa Penjualan Luar Rute yang ruteId-nya kosong (rute memang tidak
    // diketahui sales) tetap ditampilkan sebagai kelompok tersendiri, supaya
    // produk yang terjual di luar rute kontrol tetap terlihat rinciannya di
    // rekap harian — bukan cuma menambah ke Total Revenue diam-diam.
    if (!filterRute && luarSisa.length) {
      const sp = sumProduk(luarSisa);
      hasil.push({
        ruteId: "LUAR_RUTE",
        ruteNama: "Penjualan Luar Rute",
        wilayahNama: luarSisa[0].wilayahNama ? `${luarSisa[0].wilayahNama} (Luar Rute)` : "Tidak terikat rute/wilayah",
        jumlahToko: luarSisa.length,
        totalRev: luarSisa.reduce((s,k)=>s+k.totalRev,0),
        totalBonus: luarSisa.reduce((s,k)=>s+(k.totalBonus||0),0),
        jumlahTutup: 0, jumlahTidakTerjual: 0, jumlahMasalah: 0,
        ...sp,
        detail: luarSisa,
      });
    }
    return hasil;
  }, [enrichKontrol, filterTanggal, filterWilayah, filterRute, produkAktif, luarScope]);

  // ─── SIKLUS PER WILAYAH (rentang bebas, dari rute pertama s/d terakhir) ───
  // ✅ Sekarang bisa MENGGABUNGKAN siklus dari beberapa wilayah sekaligus
  // (filterSiklusWilayahs = array id wilayah, bukan cuma 1). Dikelompokkan
  // tetap per rute seperti biasa — karena tiap baris hasil sudah punya
  // kolom Wilayah sendiri, rute dari wilayah berbeda otomatis kebedakan
  // tanpa perlu grouping tambahan per wilayah.
  const rekapSiklus = useMemo(() => {
    // ✅ Hanya wilayah yang SUDAH punya rentang siklus terpilih yang ikut
    // disaring (wilayah baru ditambahkan tapi belum sempat auto-terisi
    // rentangnya — jarang terjadi, tapi dijaga supaya tidak ikut baris di
    // luar rentang siapapun).
    const activeWilayahs = filterSiklusWilayahs.filter(id => filterSiklusRanges[id]);
    if (!activeWilayahs.length) return [];
    // ✅ Penyaringan PER BARIS pakai rentang tanggal MILIK WILAYAH baris itu
    // sendiri (filterSiklusRanges[k.wilayahId]) — bukan 1 rentang global —
    // supaya saat menggabungkan wilayah dengan jumlah siklus berbeda, tiap
    // wilayah tetap hanya menyumbang siklus yang dipilih untuknya.
    const rows = enrichKontrol.filter(k => {
      if (!activeWilayahs.includes(k.wilayahId)) return false;
      const r = filterSiklusRanges[k.wilayahId];
      return k.tanggal >= r.start && k.tanggal <= r.end;
    });
    const byRute = {};
    rows.forEach(k => {
      const key = k.ruteId || "NORUTE";
      if (!byRute[key]) byRute[key] = { ruteId:k.ruteId, ruteNama:k.ruteNama, wilayahNama:k.wilayahNama, rows:[] };
      byRute[key].rows.push(k);
    });
    // ✅ Ambil semua Penjualan Luar Rute wilayah-wilayah terpilih dalam rentang
    // siklus ini lebih awal, lalu gabungkan yang sudah punya ruteId ke grup
    // rute yang bersangkutan — supaya revenue & pcs-nya ikut masuk ke rute
    // yang sebenarnya, bukan cuma jadi baris generik per wilayah di bawah.
    const luarRowsAll = luarScope.filter(pl => {
      if (!activeWilayahs.includes(pl.wilayahId)) return false;
      const r = filterSiklusRanges[pl.wilayahId];
      return pl.tanggal >= r.start && pl.tanggal <= r.end;
    });
    const luarSisa = mergeLuarRuteToByRute(byRute, luarRowsAll);
    const hasil = Object.values(byRute).map(g => {
      const sp = sumProduk(g.rows);
      const jumlahLuarRute = g.rows.filter(r=>!r.tokoId).length;
      return {
        ...g,
        ruteNama: jumlahLuarRute>0 ? `${g.ruteNama} (+${jumlahLuarRute} luar rute)` : g.ruteNama,
        jumlahToko: g.rows.filter(r=>r.tokoId).length,
        totalRev: g.rows.reduce((s,k)=>s+k.totalRev,0),
        totalBonus: g.rows.reduce((s,k)=>s+(k.totalBonus||0),0),
        ...sp,
        ...hitungStatusKunjungan(g.rows),
        detail: g.rows,
      };
    });
    // Urutkan per wilayah dulu (kalau gabungan >1 wilayah), baru per rute,
    // supaya rute-rute 1 wilayah tetap mengelompok rapi, bukan tercampur.
    hasil.sort((a,b)=>naturalCompare(a.wilayahNama, b.wilayahNama) || naturalCompare(a.ruteNama, b.ruteNama));

    // ✅ Sisa Penjualan Luar Rute yang ruteId-nya kosong (rute tidak
    // diketahui sales) tetap ditampilkan sebagai baris generik per wilayah —
    // sales tetap bertanggung jawab atas semua penjualan (sesuai rute maupun
    // di luar rute) begitu siklus wilayahnya selesai. Kalau lebih dari 1
    // wilayah digabung, dipisah per wilayah supaya rinciannya tetap jelas
    // asalnya dari wilayah mana.
    if (luarSisa.length) {
      if (filterSiklusWilayahs.length > 1) {
        const byWilLuar = {};
        luarSisa.forEach(pl => {
          const key = pl.wilayahId || "NOWIL";
          if (!byWilLuar[key]) byWilLuar[key] = [];
          byWilLuar[key].push(pl);
        });
        Object.values(byWilLuar).forEach(rowsW => hasil.push(luarRuteRow(rowsW)));
      } else {
        hasil.push(luarRuteRow(luarSisa));
      }
    }

    return hasil;
  }, [enrichKontrol, filterSiklusWilayahs, filterSiklusRanges, produkAktif, luarScope]);

  // ─── PERPUTARAN STOK (Terjual periode ÷ Stok Beredar saat ini) ───
  const perputaranStok = useMemo(() => {
    // 1) Terjual per rute, sesuai tipe periode yang dipilih (bulanan/kuartal/tahunan)
    let rowsPeriode, luarRowsPeriode;
    if (perputaranPeriodeType === "bulanan") {
      rowsPeriode = enrichKontrol.filter(k => k.tanggal?.startsWith(filterBulan));
      luarRowsPeriode = luarScope.filter(pl => pl.tanggal?.startsWith(filterBulan));
    } else if (perputaranPeriodeType === "kuartal") {
      const KUARTAL_MONTHS_LOCAL = { "1":["01","02","03"], "2":["04","05","06"], "3":["07","08","09"], "4":["10","11","12"] };
      const months = KUARTAL_MONTHS_LOCAL[filterKuartal] || [];
      rowsPeriode = enrichKontrol.filter(k => {
        if (!k.tanggal) return false;
        const [y,m] = k.tanggal.split("-");
        return y===filterTahun && months.includes(m);
      });
      luarRowsPeriode = luarScope.filter(pl => {
        if (!pl.tanggal) return false;
        const [y,m] = pl.tanggal.split("-");
        return y===filterTahun && months.includes(m);
      });
    } else {
      rowsPeriode = enrichKontrol.filter(k => k.tanggal?.startsWith(filterTahun));
      luarRowsPeriode = luarScope.filter(pl => pl.tanggal?.startsWith(filterTahun));
    }
    const terjualByRute = {};
    rowsPeriode.forEach(k => {
      const key = k.ruteId || "NORUTE";
      if (!terjualByRute[key]) terjualByRute[key] = {};
      produkAktif.forEach(p => {
        terjualByRute[key][p.id] = (terjualByRute[key][p.id]||0) + Number(k[`terjual_${p.id}`]||0);
      });
    });
    // ✅ FIX SINKRONISASI: ikutkan Penjualan Luar Rute yang sudah terkait ke
    // rute (ruteId terisi) — mode Harian/Siklus/Bulanan/Kuartal/Tahunan
    // sudah menggabungkan ini, tapi Perputaran Stok sebelumnya tidak,
    // sehingga angka "Terjual" di sini selalu lebih rendah (under-count)
    // dibanding rekap lain untuk periode yang sama persis.
    (luarRowsPeriode||[]).forEach(pl => {
      if (!pl.ruteId) return; // rute tidak diketahui — tidak bisa dikaitkan ke rute manapun di sini
      if (!terjualByRute[pl.ruteId]) terjualByRute[pl.ruteId] = {};
      produkAktif.forEach(p => {
        terjualByRute[pl.ruteId][p.id] = (terjualByRute[pl.ruteId][p.id]||0) + Number(pl[`terjual_${p.id}`]||0);
      });
    });

    // 2) Stok Beredar per rute — LIVE dari Master Toko saat ini (bukan
    //    historis per periode), karena stok memang selalu "kembali ke
    //    kapasitas etalase" tiap kunjungan kecuali ada penyesuaian —
    //    jadi yang relevan dibandingkan adalah kondisi SEKARANG.
    // ✅ FIX SINKRONISASI: sebelumnya hanya toko status "Aktif" yang dihitung
    // di sini, padahal TabKontrol mengizinkan entri kontrol (jadi ikut
    // menyumbang angka "Terjual" di atas) untuk toko berstatus "Aktif" MAUPUN
    // "Baru" (toko baru otomatis naik status jadi "Aktif" setelah 30 hari —
    // lihat autoUpgradeBaruToAktif). Kalau toko "Baru" sudah tercatat
    // penjualannya tapi stoknya tidak ikut dihitung di penyebut, persentase
    // Perputaran Stok jadi digelembungkan secara tidak akurat (pembilang naik,
    // penyebut tidak). Disamakan cakupan status-nya di sini.
    const stokByRute = {};
    tokoScope.filter(t=>t.status==="Aktif"||t.status==="Baru").forEach(t => {
      const key = t.ruteId || "NORUTE";
      if (!stokByRute[key]) stokByRute[key] = {};
      produkAktif.forEach(p => {
        stokByRute[key][p.id] = (stokByRute[key][p.id]||0) + Number(t[`stok_${p.id}`]||0);
      });
    });

    // 3) Gabungkan jadi baris per rute (dengan info wilayah)
    const ruteRows = (db.rute||[]).map(r => {
      const w = (db.wilayah||[]).find(x=>x.id===r.wilayahId);
      const stok = stokByRute[r.id] || {};
      const terjual = terjualByRute[r.id] || {};
      return { ruteId:r.id, ruteNama:r.nama, wilayahId:r.wilayahId, wilayahNama:w?.nama||"—", stok, terjual };
    }).filter(r => bolehWilayah(r.wilayahId))
      .sort((a,b) => a.wilayahNama.localeCompare(b.wilayahNama,"id",{sensitivity:"base"}) || naturalCompare(a.ruteNama,b.ruteNama));

    // ✅ FIX SINKRONISASI: toko/kontrol yang TIDAK punya rute (ruteId kosong —
    // toko belum diset rute-nya, atau rute-nya sudah terlanjur dihapus) masuk
    // ke bucket "NORUTE" di terjualByRute/stokByRute di atas, tapi sebelumnya
    // diam-diam HILANG dari sini karena ruteRows hanya dibangun dari daftar
    // db.rute (rute yang benar-benar masih ada) — Total Perputaran Stok jadi
    // under-count dan tidak sinkron dengan Rekap Harian/Bulanan/Kuartal/
    // Tahunan/Siklus, yang semuanya SUDAH menampilkan entri semacam ini
    // sebagai baris generik "Tanpa Rute"/"Tanpa Wilayah". Disamakan di sini
    // dengan menambahkan baris generik yang sama (khusus non-Sales, karena
    // wilayahnya memang tidak diketahui — tidak relevan untuk tampilan yang
    // sudah di-scope per wilayah Sales).
    if (!isSalesRestricted && (terjualByRute.NORUTE || stokByRute.NORUTE)) {
      ruteRows.push({
        ruteId: "NORUTE", ruteNama: "Tanpa Rute",
        wilayahId: "NOWIL", wilayahNama: "— (Tanpa Wilayah)",
        stok: stokByRute.NORUTE || {}, terjual: terjualByRute.NORUTE || {},
      });
    }

    // 4) Agregasi per wilayah
    const wilByMap = {};
    ruteRows.forEach(r => {
      if (!wilByMap[r.wilayahId]) wilByMap[r.wilayahId] = { wilayahId:r.wilayahId, wilayahNama:r.wilayahNama, stok:{}, terjual:{} };
      produkAktif.forEach(p => {
        wilByMap[r.wilayahId].stok[p.id] = (wilByMap[r.wilayahId].stok[p.id]||0) + (r.stok[p.id]||0);
        wilByMap[r.wilayahId].terjual[p.id] = (wilByMap[r.wilayahId].terjual[p.id]||0) + (r.terjual[p.id]||0);
      });
    });
    const wilayahRows = Object.values(wilByMap).sort((a,b)=>a.wilayahNama.localeCompare(b.wilayahNama,"id",{sensitivity:"base"}));

    // 5) Keseluruhan (total perusahaan)
    const total = { stok:{}, terjual:{} };
    wilayahRows.forEach(w => {
      produkAktif.forEach(p => {
        total.stok[p.id] = (total.stok[p.id]||0) + (w.stok[p.id]||0);
        total.terjual[p.id] = (total.terjual[p.id]||0) + (w.terjual[p.id]||0);
      });
    });

    return { ruteRows, wilayahRows, total };
  }, [enrichKontrol, db.toko, db.rute, db.wilayah, produkAktif, perputaranPeriodeType, filterBulan, filterKuartal, filterTahun, isSalesRestricted, bolehWilayah, tokoScope, luarScope]);

  // ─── BULANAN PER WILAYAH ───
  const rekapBulanan = useMemo(() => {
    const rows = enrichKontrol.filter(k =>
      k.tanggal?.startsWith(filterBulan) &&
      (!filterWilayah || k.wilayahId === filterWilayah)
    );
    if (filterWilayah) {
      // Per rute dalam wilayah
      const byRute = {};
      rows.forEach(k => {
        const key = k.ruteId || "NORUTE";
        if (!byRute[key]) byRute[key] = { ruteId:k.ruteId, ruteNama:k.ruteNama, wilayahNama:k.wilayahNama, rows:[] };
        byRute[key].rows.push(k);
      });
      // ✅ Gabungkan Penjualan Luar Rute wilayah ini di bulan ini yang sudah
      // punya ruteId ke grup rute yang bersangkutan; sisanya (ruteId kosong)
      // tetap jadi baris generik seperti sebelumnya.
      const luarRowsAll = luarScope.filter(pl => pl.wilayahId===filterWilayah && pl.tanggal?.startsWith(filterBulan));
      const luarSisa = mergeLuarRuteToByRute(byRute, luarRowsAll);
      const result = Object.values(byRute).map(g => {
        const sp = sumProduk(g.rows);
        const jumlahLuarRute = g.rows.filter(r=>!r.tokoId).length;
        return { ...g,
          ruteNama: jumlahLuarRute>0 ? `${g.ruteNama} (+${jumlahLuarRute} luar rute)` : g.ruteNama,
          jumlahKunjungan:g.rows.filter(r=>r.tokoId).length,
          totalRev:g.rows.reduce((s,k)=>s+k.totalRev,0), totalBonus:g.rows.reduce((s,k)=>s+(k.totalBonus||0),0), ...sp, ...hitungStatusKunjungan(g.rows) };
      });
      result.sort((a,b)=>naturalCompare(a.ruteNama, b.ruteNama));
      // ✅ Sisa Penjualan Luar Rute yang ruteId-nya kosong tetap ditampilkan
      // sebagai baris generik — sales tetap bertanggung jawab atas semua
      // penjualan wilayahnya.
      if (luarSisa.length) result.push(luarRuteRow(luarSisa));
      return result;
    } else {
      // Per wilayah
      const byWil = {};
      rows.forEach(k => {
        const key = k.wilayahId || "NOWIL";
        if (!byWil[key]) byWil[key] = { wilayahId:k.wilayahId, wilayahNama:k.wilayahNama, rows:[] };
        byWil[key].rows.push(k);
      });
      const result = Object.values(byWil).map(g => {
        const sp = sumProduk(g.rows);
        return { ...g, jumlahKunjungan:g.rows.length, totalRev:g.rows.reduce((s,k)=>s+k.totalRev,0), totalBonus:g.rows.reduce((s,k)=>s+(k.totalBonus||0),0), ...sp, ...hitungStatusKunjungan(g.rows) };
      });
      const luarRows = luarScope.filter(pl => pl.tanggal?.startsWith(filterBulan));
      if (luarRows.length) result.push(luarRuteRow(luarRows));
      return result;
    }
  }, [enrichKontrol, filterBulan, filterWilayah, produkAktif, luarScope]);

  // ─── KUARTAL ───
  const KUARTAL_MONTHS = { "1":["01","02","03"], "2":["04","05","06"], "3":["07","08","09"], "4":["10","11","12"] };
  const rekapKuartal = useMemo(() => {
    const months = KUARTAL_MONTHS[filterKuartal] || [];
    const rows = enrichKontrol.filter(k => {
      if (!k.tanggal) return false;
      const [y,m] = k.tanggal.split("-");
      return y===filterTahun && months.includes(m) &&
        (!filterWilayah || k.wilayahId === filterWilayah);
    });
    if (filterWilayah) {
      // Per rute per bulan
      const result = [];
      months.forEach(m => {
        const mRows = rows.filter(k=>k.tanggal.startsWith(`${filterTahun}-${m}`));
        const byRute = {};
        mRows.forEach(k => {
          const key = k.ruteId||"NORUTE";
          if (!byRute[key]) byRute[key] = { ruteId:k.ruteId, ruteNama:k.ruteNama, wilayahNama:k.wilayahNama, bulan:`${filterTahun}-${m}`, rows:[] };
          byRute[key].rows.push(k);
        });
        // ✅ Gabungkan Penjualan Luar Rute wilayah ini di bulan ini yang sudah
        // punya ruteId ke grup rute yang bersangkutan.
        const luarRowsAll = luarScope.filter(pl => pl.wilayahId===filterWilayah && pl.tanggal?.startsWith(`${filterTahun}-${m}`));
        const luarSisa = mergeLuarRuteToByRute(byRute, luarRowsAll);
        const bulanRows = Object.values(byRute).map(g => {
          const sp = sumProduk(g.rows);
          const jumlahLuarRute = g.rows.filter(r=>!r.tokoId).length;
          return { ...g,
            ruteNama: jumlahLuarRute>0 ? `${g.ruteNama} (+${jumlahLuarRute} luar rute)` : g.ruteNama,
            jumlahKunjungan:g.rows.filter(r=>r.tokoId).length,
            totalRev:g.rows.reduce((s,k)=>s+k.totalRev,0), totalBonus:g.rows.reduce((s,k)=>s+(k.totalBonus||0),0), ...sp, ...hitungStatusKunjungan(g.rows) };
        });
        bulanRows.sort((a,b)=>naturalCompare(a.ruteNama, b.ruteNama));
        result.push(...bulanRows);
        // ✅ Sisa luar rute (ruteId kosong) milik wilayah terpilih, bulan ini
        if (luarSisa.length) result.push(luarRuteRow(luarSisa, { bulan:`${filterTahun}-${m}` }));
      });
      return result;
    } else {
      // Per wilayah per bulan
      const result = [];
      months.forEach(m => {
        const mRows = rows.filter(k=>k.tanggal.startsWith(`${filterTahun}-${m}`));
        const byWil = {};
        mRows.forEach(k => {
          const key = k.wilayahId||"NOWIL";
          if (!byWil[key]) byWil[key] = { wilayahId:k.wilayahId, wilayahNama:k.wilayahNama, bulan:`${filterTahun}-${m}`, rows:[] };
          byWil[key].rows.push(k);
        });
        Object.values(byWil).forEach(g => {
          const sp = sumProduk(g.rows);
          result.push({ ...g, jumlahKunjungan:g.rows.length, totalRev:g.rows.reduce((s,k)=>s+k.totalRev,0), totalBonus:g.rows.reduce((s,k)=>s+(k.totalBonus||0),0), ...sp, ...hitungStatusKunjungan(g.rows) });
        });
        const luarRows = luarScope.filter(pl => pl.tanggal?.startsWith(`${filterTahun}-${m}`));
        if (luarRows.length) result.push(luarRuteRow(luarRows, { bulan:`${filterTahun}-${m}` }));
      });
      return result;
    }
  }, [enrichKontrol, filterKuartal, filterTahun, filterWilayah, produkAktif, luarScope]);

  // ─── TAHUNAN ───
  const rekapTahunan = useMemo(() => {
    const rows = enrichKontrol.filter(k => {
      if (!k.tanggal) return false;
      return k.tanggal.startsWith(filterTahun) && (!filterWilayah || k.wilayahId===filterWilayah);
    });
    const ALL_MONTHS = ["01","02","03","04","05","06","07","08","09","10","11","12"];
    if (filterWilayah) {
      const result = [];
      ALL_MONTHS.forEach(m => {
        const mRows = rows.filter(k=>k.tanggal.startsWith(`${filterTahun}-${m}`));
        const luarRows = luarScope.filter(pl => pl.wilayahId===filterWilayah && pl.tanggal?.startsWith(`${filterTahun}-${m}`));
        if (mRows.length===0 && luarRows.length===0) return;
        const byRute = {};
        mRows.forEach(k => {
          const key = k.ruteId||"NORUTE";
          if (!byRute[key]) byRute[key] = { ruteId:k.ruteId, ruteNama:k.ruteNama, wilayahNama:k.wilayahNama, bulan:`${filterTahun}-${m}`, rows:[] };
          byRute[key].rows.push(k);
        });
        const luarSisa = mergeLuarRuteToByRute(byRute, luarRows);
        const bulanRows = Object.values(byRute).map(g => {
          const sp = sumProduk(g.rows);
          const jumlahLuarRute = g.rows.filter(r=>!r.tokoId).length;
          return { ...g,
            ruteNama: jumlahLuarRute>0 ? `${g.ruteNama} (+${jumlahLuarRute} luar rute)` : g.ruteNama,
            jumlahKunjungan:g.rows.filter(r=>r.tokoId).length,
            totalRev:g.rows.reduce((s,k)=>s+k.totalRev,0), totalBonus:g.rows.reduce((s,k)=>s+(k.totalBonus||0),0), ...sp, ...hitungStatusKunjungan(g.rows) };
        });
        bulanRows.sort((a,b)=>naturalCompare(a.ruteNama, b.ruteNama));
        result.push(...bulanRows);
        // ✅ Sisa luar rute (ruteId kosong) milik wilayah terpilih, bulan ini
        if (luarSisa.length) result.push(luarRuteRow(luarSisa, { bulan:`${filterTahun}-${m}` }));
      });
      return result;
    } else {
      const result = [];
      ALL_MONTHS.forEach(m => {
        const mRows = rows.filter(k=>k.tanggal.startsWith(`${filterTahun}-${m}`));
        const luarRows = luarScope.filter(pl => pl.tanggal?.startsWith(`${filterTahun}-${m}`));
        if (mRows.length===0 && luarRows.length===0) return;
        const byWil = {};
        mRows.forEach(k => {
          const key = k.wilayahId||"NOWIL";
          if (!byWil[key]) byWil[key] = { wilayahId:k.wilayahId, wilayahNama:k.wilayahNama, bulan:`${filterTahun}-${m}`, rows:[] };
          byWil[key].rows.push(k);
        });
        Object.values(byWil).forEach(g => {
          const sp = sumProduk(g.rows);
          result.push({ ...g, jumlahKunjungan:g.rows.length, totalRev:g.rows.reduce((s,k)=>s+k.totalRev,0), totalBonus:g.rows.reduce((s,k)=>s+(k.totalBonus||0),0), ...sp, ...hitungStatusKunjungan(g.rows) });
        });
        if (luarRows.length) result.push(luarRuteRow(luarRows, { bulan:`${filterTahun}-${m}` }));
      });
      return result;
    }
  }, [enrichKontrol, filterTahun, filterWilayah, produkAktif, luarScope]);
  // (dependency analytics.penjualanLuar sudah ada di atas — dipertahankan)

  // ─── RANKING TOKO — Terlaris / tidak laku, dengan filter kunjungan & penjualan ───
  // Logika murni ada di lib/rankingToko.js (ada tesnya di tests/ranking-toko.test.mjs).
  // ✅ FIX: batas "3/6 Bulan Terakhir" dulu dihitung pakai toISOString() sehingga di WIB
  // (UTC+7) bergeser 1 bulan (3 bulan terakhir ternyata mengambil 4 bulan). Sekarang
  // memakai tanggal LOKAL perangkat.
  const rankingPeriode = useMemo(
    () => batasPeriodeRanking(rankingScope, { dari: rankingDari, sampai: rankingSampai }),
    [rankingScope, rankingDari, rankingSampai]
  );
  const rankingByJumlah = useMemo(() => hitungRankingToko({
    kontrol: enrichKontrol,
    toko: tokoScope, rute: ruteScope, wilayah: db.wilayah,
    produkIds: produkAktif.map(p => p.id),
    filterWilayah,
    periode: rankingPeriode,
    hitungKunjungan: rankingHitung,
    kunjunganOp: rankingKunjunganOp, kunjunganN: rankingKunjunganN,
    penjualanOp: rankingPenjualanOp, penjualanN: rankingPenjualanN,
    sertakanTanpaKunjungan: rankingSertakanNol,
    urut: rankingSortBy, arah: rankingSortDir,
  }), [enrichKontrol, tokoScope, ruteScope, db.wilayah, produkAktif, filterWilayah, rankingPeriode,
      rankingHitung, rankingKunjunganOp, rankingKunjunganN, rankingPenjualanOp, rankingPenjualanN,
      rankingSertakanNol, rankingSortBy, rankingSortDir]);
  const rankingTanpaPenjualan = useMemo(() => rankingByJumlah.filter(r => r.totalTerjual === 0).length, [rankingByJumlah]);

  // ─── RANKING TOKO — Konsisten terjual N bulan berturut-turut ───
  // Sebuah bulan dihitung "terjual" untuk toko itu kalau totalTerjual > 0
  // pada SALAH SATU entri kontrol di bulan itu. Streak dihitung dari
  // deretan bulan (YYYY-MM) yang berurutan tanpa jeda.
  const KONSISTEN_MIN_BULAN = 3;
  const rankingKonsisten = useMemo(() => {
    const isNextMonth = (a, b) => {
      const [ay, am] = a.split("-").map(Number);
      const [by, bm] = b.split("-").map(Number);
      return (by*12+bm) - (ay*12+am) === 1;
    };
    const byToko = {};
    enrichKontrol.forEach(k => {
      if (!k.tokoId || !k.tanggal) return;
      if (filterWilayah && k.wilayahId !== filterWilayah) return;
      if ((k.totalTerjual||0) <= 0) return; // hanya bulan yang BENAR-BENAR ada penjualan
      const bln = k.tanggal.slice(0,7);
      if (!byToko[k.tokoId]) byToko[k.tokoId] = { tokoId:k.tokoId, tokoNama:k.tokoNama, ruteNama:k.ruteNama, wilayahNama:k.wilayahNama, months: new Set() };
      byToko[k.tokoId].months.add(bln);
    });
    const list = Object.values(byToko).map(info => {
      const sorted = [...info.months].sort();
      let longest = 1, current = 1;
      for (let i=1; i<sorted.length; i++) {
        current = isNextMonth(sorted[i-1], sorted[i]) ? current+1 : 1;
        if (current > longest) longest = current;
      }
      return { ...info, totalBulanTerjual: sorted.length, streakTerpanjang: sorted.length ? longest : 0, bulanTerakhir: sorted[sorted.length-1] || "-" };
    });
    return list.filter(r => r.streakTerpanjang >= KONSISTEN_MIN_BULAN)
      .sort((a,b) => b.streakTerpanjang - a.streakTerpanjang || b.totalBulanTerjual - a.totalBulanTerjual);
  }, [enrichKontrol, filterWilayah]);

  // ─── BUILD COLUMNS ───
  const produkCols = produkAktif.flatMap(p => [
    { key:`stok_${p.id}`,    label:`Stok ${p.id}`, render:v=><span>{fmtDash(v)}</span> },
    { key:`terjual_${p.id}`, label:`Jual ${p.id}`, render:v=><b style={{ color:T.green }}>{fmtDash(v)}</b> },
    { key:`bonus_${p.id}`,   label:`Bonus ${p.id}`,render:v=><span style={{ color:T.gold }}>{fmtDash(v)}</span> },
    { key:`rusak_${p.id}`, label:`Rusak ${p.id}`, render:v=>fmtDash(v) },
  ]);

  const colsHarian = [
    { key:"ruteNama",       label:"Rute",         render:v=><b>{v}</b> },
    { key:"wilayahNama",    label:"Wilayah",      render:v=><Badge color={T.green}>{v}</Badge> },
    { key:"jumlahToko",     label:"Jml Toko",     render:v=><span style={{ fontWeight:700,color:T.blue }}>{v}</span> },
    { key:"jumlahTutup",        label:"Toko Tutup",      render:v=>v>0?<Badge color={T.blue} bg={"#DBEAFE"}>{v} tutup</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahTidakTerjual", label:"Tidak Terjual",   render:v=>v>0?<Badge color={"#CA8A04"} bg={"#FEF9C3"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahMasalah",      label:"Bermasalah",      render:v=>v>0?<Badge color={"#DC2626"} bg={"#FEE2E2"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    ...produkCols,
    { key:"totalRev",       label:"Revenue",      render:v=><b style={{ color:T.green }}>{fmtRpDash(v)}</b> },
    { key:"totalBonus",     label:"Total Bonus",  render:v=><span style={{ color:T.gold }}>{Number(v)>0 ? `${fmt(v)} pcs` : "-"}</span> },
  ];
  const colsBulananWil = [
    { key:"wilayahNama",    label:"Wilayah",      render:v=><b>{v||"—"}</b> },
    { key:"jumlahKunjungan",label:"Kunjungan",    render:v=><span style={{ fontWeight:700,color:T.blue }}>{v}</span> },
    { key:"jumlahTutup",        label:"Toko Tutup",      render:v=>v>0?<Badge color={T.blue} bg={"#DBEAFE"}>{v} tutup</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahTidakTerjual", label:"Tidak Terjual",   render:v=>v>0?<Badge color={"#CA8A04"} bg={"#FEF9C3"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahMasalah",      label:"Bermasalah",      render:v=>v>0?<Badge color={"#DC2626"} bg={"#FEE2E2"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    ...produkCols,
    { key:"totalRev",       label:"Revenue",      render:v=><b style={{ color:T.green }}>{fmtRpDash(v)}</b> },
    { key:"totalBonus",     label:"Total Bonus",  render:v=><span style={{ color:T.gold }}>{Number(v)>0 ? `${fmt(v)} pcs` : "-"}</span> },
  ];
  const colsBulananRute = [
    { key:"ruteNama",       label:"Rute",         render:v=><b>{v}</b> },
    { key:"wilayahNama",    label:"Wilayah",      render:v=><Badge color={T.green}>{v}</Badge> },
    { key:"jumlahKunjungan",label:"Kunjungan",    render:v=><span style={{ fontWeight:700,color:T.blue }}>{v}</span> },
    { key:"jumlahTutup",        label:"Toko Tutup",      render:v=>v>0?<Badge color={T.blue} bg={"#DBEAFE"}>{v} tutup</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahTidakTerjual", label:"Tidak Terjual",   render:v=>v>0?<Badge color={"#CA8A04"} bg={"#FEF9C3"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahMasalah",      label:"Bermasalah",      render:v=>v>0?<Badge color={"#DC2626"} bg={"#FEE2E2"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    ...produkCols,
    { key:"totalRev",       label:"Revenue",      render:v=><b style={{ color:T.green }}>{fmtRpDash(v)}</b> },
    { key:"totalBonus",     label:"Total Bonus",  render:v=><span style={{ color:T.gold }}>{Number(v)>0 ? `${fmt(v)} pcs` : "-"}</span> },
  ];
  const colsKuartalWil = [
    { key:"bulan",          label:"Bulan",        render:v=><Badge color={T.blue}>{v}</Badge> },
    { key:"wilayahNama",    label:"Wilayah",      render:v=><b>{v||"—"}</b> },
    { key:"jumlahKunjungan",label:"Kunjungan",    render:v=><span style={{ fontWeight:700,color:T.teal }}>{v}</span> },
    { key:"jumlahTutup",        label:"Toko Tutup",      render:v=>v>0?<Badge color={T.blue} bg={"#DBEAFE"}>{v} tutup</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahTidakTerjual", label:"Tidak Terjual",   render:v=>v>0?<Badge color={"#CA8A04"} bg={"#FEF9C3"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahMasalah",      label:"Bermasalah",      render:v=>v>0?<Badge color={"#DC2626"} bg={"#FEE2E2"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    ...produkCols,
    { key:"totalRev",       label:"Revenue",      render:v=><b style={{ color:T.green }}>{fmtRpDash(v)}</b> },
    { key:"totalBonus",     label:"Total Bonus",  render:v=><span style={{ color:T.gold }}>{Number(v)>0 ? `${fmt(v)} pcs` : "-"}</span> },
  ];
  const colsKuartalRute = [
    { key:"bulan",          label:"Bulan",        render:v=><Badge color={T.blue}>{v}</Badge> },
    { key:"ruteNama",       label:"Rute",         render:v=><b>{v}</b> },
    { key:"wilayahNama",    label:"Wilayah",      render:v=><Badge color={T.green}>{v}</Badge> },
    { key:"jumlahKunjungan",label:"Kunjungan",    render:v=><span style={{ fontWeight:700,color:T.teal }}>{v}</span> },
    { key:"jumlahTutup",        label:"Toko Tutup",      render:v=>v>0?<Badge color={T.blue} bg={"#DBEAFE"}>{v} tutup</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahTidakTerjual", label:"Tidak Terjual",   render:v=>v>0?<Badge color={"#CA8A04"} bg={"#FEF9C3"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"jumlahMasalah",      label:"Bermasalah",      render:v=>v>0?<Badge color={"#DC2626"} bg={"#FEE2E2"}>{v} toko</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    ...produkCols,
    { key:"totalRev",       label:"Revenue",      render:v=><b style={{ color:T.green }}>{fmtRpDash(v)}</b> },
    { key:"totalBonus",     label:"Total Bonus",  render:v=><span style={{ color:T.gold }}>{Number(v)>0 ? `${fmt(v)} pcs` : "-"}</span> },
  ];

  const rankingMenurun = rankingSortDir === "desc";
  const colsRanking = [
    // Piala/medali hanya untuk urutan "tertinggi" — kalau diurutkan terendah, #1 justru toko paling sepi.
    { key:"rank",           label:"#",            render:v=><b style={{ color: rankingMenurun ? (v===1?T.gold:v===2?T.gray500:v===3?"#B45309":T.gray400) : T.gray400, display:"inline-flex", alignItems:"center" }}>{rankingMenurun && v<=3 ? [<Icon.trophy key="t" size={15} strokeWidth={2}/>,<Icon.medal key="m" size={15} strokeWidth={2}/>,<Icon.award key="a" size={15} strokeWidth={2}/>][v-1] : v}</b> },
    { key:"tokoNama",       label:"Toko",         render:v=><b>{v}</b> },
    { key:"ruteNama",       label:"Rute",         render:v=><span>{v}</span> },
    { key:"wilayahNama",    label:"Wilayah",      render:v=><Badge color={T.green}>{v}</Badge> },
    { key:"jumlahKunjungan",label:"Kunjungan",    render:v=><span style={{ fontWeight:700,color:T.blue }}>{v}</span> },
    { key:"kunjunganTerjual", label:"Kunj. Ada Jual", render:v=>Number(v)>0?<span style={{ color:T.green, fontWeight:700 }}>{v}</span>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"kunjunganNol",   label:"Kunj. Tanpa Jual", render:v=>Number(v)>0?<Badge color={"#CA8A04"} bg={"#FEF9C3"}>{v}</Badge>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"nolBeruntun",    label:"Nol Beruntun (terbaru)", render:v=>Number(v)>=2?<Badge color={"#DC2626"} bg={"#FEE2E2"}>{v}x</Badge>:Number(v)===1?<span>1x</span>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"totalTerjual",   label:"Total Terjual",render:v=><b style={{ color:T.purple }}>{Number(v)>0 ? `${fmt(v)} pcs` : "-"}</b> },
    { key:"totalRev",       label:"Revenue",      render:v=><b style={{ color:T.green }}>{fmtRpDash(v)}</b> },
    { key:"terakhirTerjual",label:"Terakhir Terjual", render:v=>v?<span>{v}</span>:<span style={{ color:T.gray300 }}>-</span> },
    { key:"terakhirDikunjungi", label:"Terakhir Dikunjungi", render:v=>v?<span>{v}</span>:<span style={{ color:T.gray300 }}>-</span> },
  ];

  // ─── Ambil data & kolom aktif ───
  let activeData = [], activeCols = [], activeTitle = "", activeFilename = "";
  if (mode==="harian") {
    activeData = rekapHarian;
    activeCols = colsHarian;
    activeTitle = `Rekap Harian ${filterTanggal}${filterWilayah?" – "+(db.wilayah||[]).find(w=>w.id===filterWilayah)?.nama||"":""}`;
    activeFilename = `rekap_harian_${filterTanggal}`;
  } else if (mode==="bulanan") {
    activeData = rekapBulanan;
    activeCols = filterWilayah ? colsBulananRute : colsBulananWil;
    activeTitle = `Rekap Bulanan ${filterBulan}${filterWilayah?" – "+(db.wilayah||[]).find(w=>w.id===filterWilayah)?.nama||"":"" }`;
    activeFilename = `rekap_bulanan_${filterBulan}`;
  } else if (mode==="kuartal") {
    activeData = rekapKuartal;
    activeCols = filterWilayah ? colsKuartalRute : colsKuartalWil;
    activeTitle = `Rekap Kuartal ${filterKuartal} Tahun ${filterTahun}${filterWilayah?" – "+(db.wilayah||[]).find(w=>w.id===filterWilayah)?.nama||"":""}`;
    activeFilename = `rekap_kuartal${filterKuartal}_${filterTahun}`;
  } else if (mode==="ranking") {
    activeData = rankingByJumlah;
    activeCols = colsRanking;
    const scopeLabel = labelPeriodeRanking(rankingScope, { dari: rankingDari, sampai: rankingSampai });
    const filterLabel = [
      rankingKunjunganOp !== "semua" && rankingKunjunganN !== "" ? `Kunjungan ${{ tepat:"=", min:"≥", maks:"≤" }[rankingKunjunganOp]} ${rankingKunjunganN}` : "",
      rankingPenjualanOp === "nol" ? "Tanpa Penjualan"
        : rankingPenjualanOp === "ada" ? "Ada Penjualan"
        : (rankingPenjualanOp === "min" || rankingPenjualanOp === "maks") && rankingPenjualanN !== "" ? `Terjual ${rankingPenjualanOp==="min"?"≥":"≤"} ${rankingPenjualanN} pcs` : "",
    ].filter(Boolean).join(", ");
    activeTitle = `Ranking Toko ${rankingMenurun ? "Terlaris" : "Terendah"} — ${scopeLabel}${filterLabel?` (${filterLabel})`:""}${filterWilayah?" – "+(db.wilayah||[]).find(w=>w.id===filterWilayah)?.nama||"":""}`;
    activeFilename = `ranking_toko_${rankingScope}${rankingPenjualanOp==="nol"?"_tanpa_penjualan":""}`;
  } else if (mode==="siklus") {
    activeData = rekapSiklus;
    activeCols = colsHarian;
    // ✅ Judul sekarang menampilkan rentang MASING-MASING wilayah (bukan 1
    // rentang global) supaya jelas siklus mana yang sedang digabung per
    // wilayah — penting begitu wilayah punya rentang siklus yang beda.
    const wilRangeList = filterSiklusWilayahs.map(id => {
      const nama = (db.wilayah||[]).find(w=>w.id===id)?.nama || id;
      const r = filterSiklusRanges[id];
      return r ? `${nama} (${r.start} s/d ${r.end})` : `${nama} (?)`;
    });
    activeTitle = filterSiklusWilayahs.length
      ? `Siklus Kontrol ${filterSiklusWilayahs.length>1 ? "Gabungan: " : ""}${wilRangeList.join(" + ")}`
      : "Siklus Kontrol — pilih wilayah dulu";
    activeFilename = `siklus_${filterSiklusWilayahs.join("-")||"wilayah"}_${siklusCombinedRange?.start||""}_${siklusCombinedRange?.end||""}`;
  } else if (mode==="perputaran") {
    // Tampilan layarnya "bespoke" (PerputaranDetail, 3 tabel bertingkat),
    // tapi untuk export perlu diratakan jadi 1 tabel biasa: setiap baris
    // = 1 cakupan (Keseluruhan/Wilayah/Rute), kolom = Terjual, Stok Beredar,
    // dan Persentase per produk.
    const perpRows = [];
    perpRows.push({ cakupan:"Keseluruhan", nama:"Semua Wilayah",
      ...Object.fromEntries(produkAktif.flatMap(p => [
        [`terjual_${p.id}`, perputaranStok.total.terjual[p.id]||0],
        [`stok_${p.id}`, perputaranStok.total.stok[p.id]||0],
        [`pct_${p.id}`, perputaranStok.total.stok[p.id] ? `${((perputaranStok.total.terjual[p.id]||0)/perputaranStok.total.stok[p.id]*100).toFixed(1)}%` : "—"],
      ])) });
    perputaranStok.wilayahRows.forEach(w => perpRows.push({ cakupan:"Wilayah", nama:w.wilayahNama,
      ...Object.fromEntries(produkAktif.flatMap(p => [
        [`terjual_${p.id}`, w.terjual[p.id]||0],
        [`stok_${p.id}`, w.stok[p.id]||0],
        [`pct_${p.id}`, w.stok[p.id] ? `${((w.terjual[p.id]||0)/w.stok[p.id]*100).toFixed(1)}%` : "—"],
      ])) }));
    perputaranStok.ruteRows.forEach(r => perpRows.push({ cakupan:"Rute", nama:`${r.ruteNama} (${r.wilayahNama})`,
      ...Object.fromEntries(produkAktif.flatMap(p => [
        [`terjual_${p.id}`, r.terjual[p.id]||0],
        [`stok_${p.id}`, r.stok[p.id]||0],
        [`pct_${p.id}`, r.stok[p.id] ? `${((r.terjual[p.id]||0)/r.stok[p.id]*100).toFixed(1)}%` : "—"],
      ])) }));
    activeData = perpRows;
    activeCols = [
      { key:"cakupan", label:"Cakupan" },
      { key:"nama", label:"Nama" },
      ...produkAktif.flatMap(p => [
        { key:`terjual_${p.id}`, label:`${p.nama} - Terjual` },
        { key:`stok_${p.id}`, label:`${p.nama} - Stok Beredar` },
        { key:`pct_${p.id}`, label:`${p.nama} - %` },
      ]),
    ];
    const periodeLabel = perputaranPeriodeType==="bulanan" ? filterBulan
      : perputaranPeriodeType==="kuartal" ? `Q${filterKuartal} ${filterTahun}` : filterTahun;
    activeTitle = `Perputaran Stok (${periodeLabel})`;
    activeFilename = `perputaran_stok_${perputaranPeriodeType}_${periodeLabel}`;
  } else {
    activeData = rekapTahunan;
    activeCols = filterWilayah ? colsKuartalRute : colsKuartalWil;
    activeTitle = `Rekap Tahunan ${filterTahun}${filterWilayah?" – "+(db.wilayah||[]).find(w=>w.id===filterWilayah)?.nama||"":""}`;
    activeFilename = `rekap_tahunan_${filterTahun}`;
  }

  // ─── Summary cards ───
  // ⚠️ FIX TRIPLE-COUNT: untuk mode Perputaran Stok, activeData (perpRows)
  // berisi 3 tingkat baris sekaligus dalam 1 array — "🌍 Keseluruhan" (1
  // baris = total nasional), "📍 Wilayah" (jumlahnya = total nasional lagi),
  // dan "🛣️ Rute" (jumlahnya = total nasional lagi juga). Array ini memang
  // dirancang begitu supaya file ekspor jadi 1 tabel datar berjenjang.
  // Tapi kalau di-reduce polos seperti mode lain (yang activeData-nya flat,
  // baris SALING EKSKLUSIF), angka "Terjual" jadi ke-hitung 3x lipat
  // (Keseluruhan + semua Wilayah + semua Rute ditumpuk). Makanya sebelumnya
  // Jual Roll 7500 tampil 30 pcs padahal aslinya cuma 10 pcs (10 × 3 level).
  // Untuk mode ini, sumber angka yang benar adalah perputaranStok.total
  // (dihitung sekali, bukan hasil jumlah baris yang tumpang tindih).
  const isPerputaran = mode === "perputaran";
  const totalRevAll = isPerputaran ? 0 : activeData.reduce((s,r)=>s+r.totalRev,0);
  // ✅ FIX SINKRONISASI: margin sebelumnya hardcoded *0.7 di tab ini,
  // sekarang ikut config yang sama dengan Tab Bagi Hasil & Dashboard.
  const marginPctRekap = Number(db.bagiHasilConfig?.marginLaba) || 70;
  // ✅ FIX "Laba Est. masih pakai margin, padahal konfigurasi di Tab Bagi
  // Hasil pakai HPP" (bug kembar dari yang sudah diperbaiki di Dashboard —
  // luput di sini karena fix sebelumnya cuma menyentuh Dashboard.jsx):
  // kartu "Laba Est." & "Laba Bersih Est." di Rekap SELALU menghitung pakai
  // rumus margin%, tidak peduli metodeHpp yang dipilih user. Sekarang ikuti
  // metodeHppGlobal dari useAnalytics (sumber sama dengan Dashboard). Total
  // HPP dihitung dari terjual_${produkId} × hargaModal tiap baris activeData
  // — field ini sudah tersedia di SEMUA mode (harian/siklus/bulanan/kuartal/
  // tahunan) lewat sumProduk(), termasuk baris "Penjualan Luar Rute", jadi
  // tidak perlu query ulang data mentah kontrol per mode.
  const metodeHppRekap = analytics.metodeHppGlobal === "otomatis" ? "otomatis" : "manual";
  const totalHppAll = useMemo(() => {
    if (metodeHppRekap !== "otomatis" || isPerputaran) return 0;
    return activeData.reduce((s,r) => s + produkAktif.reduce((s2,p) =>
      s2 + ((Number(r[`terjual_${p.id}`])||0) + (analytics.bonusMasukHpp ? Number(r[`bonus_${p.id}`])||0 : 0)) * (Number(p.hargaModal)||0), 0), 0);
  }, [activeData, produkAktif, metodeHppRekap, isPerputaran, analytics.bonusMasukHpp]);
  const labaBersihAll = metodeHppRekap === "otomatis"
    ? totalRevAll - totalHppAll
    : totalRevAll * (marginPctRekap/100);
  const labaLabelRekap = metodeHppRekap === "otomatis" ? "Laba Kotor Est. (HPP)" : `Margin ${marginPctRekap}% (asumsi)`;
  const totalKunjungan = isPerputaran ? 0 : activeData.reduce((s,r)=>s+(r.jumlahToko||r.jumlahKunjungan||0),0);
  const totalBonusAll = isPerputaran ? 0 : activeData.reduce((s,r)=>s+(r.totalBonus||0),0);
  const totalTutupAll = isPerputaran ? 0 : activeData.reduce((s,r)=>s+(r.jumlahTutup||0),0);
  const totalTidakTerjualAll = isPerputaran ? 0 : activeData.reduce((s,r)=>s+(r.jumlahTidakTerjual||0),0);
  const totalMasalahAll = isPerputaran ? 0 : activeData.reduce((s,r)=>s+(r.jumlahMasalah||0),0);
  // ✅ BARU: Ringkasan Uang (Diterima dari Penjualan, Piutang Baru, Tagihan Lama
  // Diterima, Total Harus Disetor Sales) — rumus SAMA dengan kartu di Tab Kontrol
  // (ringkasanUangKontrol). Sumbernya baris kontrol di tiap kelompok rekap
  // (g.rows, atau g.detail untuk kelompok yang hanya punya detail).
  // ⚠️ Di Rekap field `status` baris kontrol sudah ditimpa jadi status stok
  // ("Habis"/"Laku Sebagian"/…) oleh useAnalytics — tapi entri "menunggu"/"ditolak"
  // SUDAH dibuang di hulu (useAnalytics), jadi tidak perlu disaring lagi di sini.
  // Penjualan Luar Rute (tanpa tokoId) IKUT dihitung: form-nya tidak punya kolom
  // setoran/tagihan lama, jadi dianggap diterima penuh (= nilai penjualan, tanpa piutang).
  // Mode Ranking Toko & Perputaran Stok tidak punya cakupan uang per periode → tidak dihitung.
  const adaRingkasanUang = mode !== "perputaran" && mode !== "ranking";
  const ringkasanUang = useMemo(() => {
    if (!adaRingkasanUang) return null;
    const rows = activeData.flatMap(g => g.rows || g.detail || []);
    // `produkAktif` dikirim agar piutang produk rusak (ditanggung toko/sales) ikut di "Piutang Baru".
    return ringkasanUangKontrol(rows, produkAktif);
  }, [activeData, adaRingkasanUang, produkAktif]);
  // ✅ BARU: "Sisa Piutang" — jembatan antara "Piutang Timbul (kotor)" di atas (arus, tidak pernah
  // turun) dan saldo di Neraca Keuangan → Hutang/Piutang (sisa = nominalAwal − terbayar).
  // Cakupannya SAMA dengan Ringkasan Uang (baris kontrol yang sama), jadi: timbul − terbayar = sisa.
  // Hanya Admin/Manajer: Rules hutangPiutang menolak baca untuk Sales, jadi di device Sales
  // angkanya pasti 0 dan menyesatkan kalau ditampilkan.
  const sisaPiutang = useMemo(() => {
    if (!adaRingkasanUang || isSalesRestricted) return null;
    const rows = activeData.flatMap(g => g.rows || g.detail || []);
    return ringkasSisaPiutang({
      rows, hutangPiutang: db.hutangPiutang || [], db,
      filterWilayahId: filterWilayah || "", filterRuteId: mode==="harian" ? (filterRute || "") : "",
    });
  }, [activeData, adaRingkasanUang, isSalesRestricted, db, filterWilayah, filterRute, mode]);
  // Selisih "Piutang Timbul" (dihitung dari kontrol) vs yang sudah tercatat di Neraca. > 0 berarti ada
  // kunjungan yang piutangnya belum dibuat (mis. disetujui otomatis 24 jam, belum dibuka Admin/Manajer).
  const piutangBelumTercatat = sisaPiutang && ringkasanUang
    ? Math.max(0, ringkasanUang.piutangBaru - sisaPiutang.timbulTercatat) : 0;
  // ✅ BARU: jumlah toko yang statusnya Non-Aktif ("ditarik" lewat fitur
  // Tarik/Nonaktifkan Toko), dibatasi sesuai filter Wilayah/Rute yang sedang
  // aktif di Rekap. Beda dengan Tutup/Tidak Terjual/Bermasalah yang dihitung
  // dari entri kontrol per kunjungan, ini snapshot status TERKINI toko
  // (bukan kejadian yang terikat tanggal), jadi ditampilkan sebagai satu
  // angka ringkasan, bukan pecahan per baris wilayah/rute.
  const totalTokoDitarik = useMemo(() => {
    return tokoScope.filter(t => {
      if (t.status !== "Non-Aktif") return false;
      if (filterRute) return t.ruteId === filterRute;
      if (filterWilayah) {
        const rute = (db.rute||[]).find(r=>r.id===t.ruteId);
        return !!rute && rute.wilayahId === filterWilayah;
      }
      return true;
    }).length;
  }, [tokoScope, db.rute, filterWilayah, filterRute]);

  // ─── RINGKASAN TOKO khusus mode "Siklus Wilayah" ───
  // Angka tambahan yang diminta muncul di bagian Ringkasan hasil ekspor
  // Rekap → Siklus Wilayah. Sejak riwayat status toko (statusHistory)
  // ditambahkan, 3 dari 4 angka ini SEKARANG dihitung dari tanggal PASTI
  // perubahan status (bukan cuma status toko saat ini/hari ini dibuka):
  //  1) Jumlah Data Toko Keseluruhan  : semua toko terdaftar (apa pun
  //     statusnya) di wilayah yang dipilih — snapshot data master saat ini
  //     (aplikasi tidak melacak tanggal toko didaftarkan untuk semua toko,
  //     jadi angka ini tetap snapshot terkini, bukan historis).
  //  2) Toko Aktif saat Siklus Kontrol berlangsung : toko UNIK yang
  //     benar-benar ADA entri kontrolnya (dikunjungi) dalam rentang tanggal
  //     siklus ini — selalu akurat karena berdasar tanggal kunjungan asli.
  //  3) Toko Ditarik/Non-Aktif saat Siklus berlangsung : toko (di wilayah
  //     terpilih) yang riwayat statusnya BERUBAH MENJADI "Non-Aktif" dengan
  //     TANGGAL PERUBAHAN jatuh di dalam rentang siklus WILAYAHNYA SENDIRI
  //     (filterSiklusRanges[wilayahId]) — dihitung dari statusHistory,
  //     akurat untuk toko yang statusnya diubah SETELAH fitur riwayat ini
  //     ada. Toko lama yang belum pernah statusnya diubah sejak fitur ini
  //     ditambahkan tidak akan muncul di sini walau statusnya Non-Aktif
  //     sekarang (karena tanggal pastinya memang tidak diketahui).
  //  4) Toko Aktif untuk Siklus Kontrol Berikutnya : toko (di wilayah
  //     terpilih) yang REKONSTRUKSI status-nya PADA AKHIR siklus WILAYAHNYA
  //     SENDIRI (filterSiklusRanges[wilayahId].end), berdasar statusHistory,
  //     masih Aktif/Baru (bukan Non-Aktif) — sehingga tetap akurat walau
  //     dibuka jauh setelah siklusnya lewat dan status toko sudah berubah
  //     lagi sesudahnya.
  // Catatan kompatibilitas: toko yang BELUM PERNAH punya statusHistory
  // (dibuat/diubah sebelum fitur ini ada) di-fallback ke status TERKINI —
  // lihat statusTokoPadaTanggal() di lib/dataHelpers.js.
  const siklusTokoSummary = useMemo(() => {
    const activeWilayahs = filterSiklusWilayahs.filter(id => filterSiklusRanges[id]);
    if (!activeWilayahs.length) {
      return { totalToko:0, aktifSaatSiklus:0, ditarikSaatSiklus:0, aktifSiklusBerikutnya:0, adaTanpaRiwayat:false };
    }
    const ruteList = ruteScope.filter(r=>activeWilayahs.includes(r.wilayahId));
    const ruteIdsWilayah = new Set(ruteList.map(r=>r.id));
    const ruteWilayahMap = {};
    ruteList.forEach(r => { ruteWilayahMap[r.id] = r.wilayahId; });
    const tokoWilayah = tokoScope.filter(t=>ruteIdsWilayah.has(t.ruteId));
    const totalToko = tokoWilayah.length;

    // (2) Toko unik yang benar-benar dikunjungi selama rentang siklus MILIK
    // WILAYAHNYA MASING-MASING (bukan 1 rentang global).
    const tokoIdsDikunjungi = new Set(
      enrichKontrol.filter(k => {
        if (!k.tokoId || !activeWilayahs.includes(k.wilayahId)) return false;
        const r = filterSiklusRanges[k.wilayahId];
        return k.tanggal >= r.start && k.tanggal <= r.end;
      }).map(k=>k.tokoId)
    );

    // (3) Toko yang riwayat statusnya berubah jadi "Non-Aktif" TEPAT di
    // dalam rentang tanggal siklus wilayahnya sendiri (tanggal pasti, dari
    // statusHistory).
    let ditarikSaatSiklus = 0;
    tokoWilayah.forEach(t => {
      const r = filterSiklusRanges[ruteWilayahMap[t.ruteId]];
      if (!r) return;
      const riwayat = Array.isArray(t.statusHistory) ? t.statusHistory : [];
      const ditarikDiSiklusIni = riwayat.some(rw =>
        rw.status === "Non-Aktif" && rw.tanggal >= r.start && rw.tanggal <= r.end
      );
      if (ditarikDiSiklusIni) ditarikSaatSiklus++;
    });

    // (4) Toko yang statusnya (direkonstruksi pada akhir siklus WILAYAHNYA
    // sendiri) masih Aktif/Baru — pool yang diperkirakan masuk siklus
    // berikutnya.
    const aktifSiklusBerikutnya = tokoWilayah.filter(t => {
      const r = filterSiklusRanges[ruteWilayahMap[t.ruteId]];
      if (!r) return false;
      return statusTokoPadaTanggal(t, r.end) !== "Non-Aktif";
    }).length;

    const adaTanpaRiwayat = tokoWilayah.some(t => !Array.isArray(t.statusHistory) || t.statusHistory.length===0);

    return { totalToko, aktifSaatSiklus: tokoIdsDikunjungi.size, ditarikSaatSiklus, aktifSiklusBerikutnya, adaTanpaRiwayat };
  }, [ruteScope, tokoScope, enrichKontrol, filterSiklusWilayahs, filterSiklusRanges]);

  // ─── RENDER HARIAN DETAIL (per toko dalam rute) ───
  function PerputaranDetail() {
    const { ruteRows, wilayahRows, total } = perputaranStok;

    // Format 1 sel: "terjual/stok (persentase%)" — kalau stok 0 DAN terjual
    // juga 0, tampilkan "—" (memang tidak ada aktivitas apa pun).
    // ⚠️ FIX: sebelumnya stok=0 langsung ditampilkan "—" TANPA peduli apakah
    // terjual>0 — ini menyembunyikan histori penjualan pada kasus produk
    // yang sudah ditarik dari rute (stok LIVE Master Toko jadi 0 setelah
    // ditarik) padahal periode yang direkap masih mencatat ada penjualan
    // saat produk itu masih beredar. Total per Wilayah/Perusahaan tetap
    // benar (dihitung dari penjumlahan terjual & stok terpisah), tapi baris
    // Per Rute jadi terlihat kosong padahal datanya ada — sekarang
    // ditampilkan sebagai warning "terjual/0 ⚠️" supaya kasus ini tetap
    // kelihatan, bukan hilang senyap.
    function selPerputaran(terjual, stok) {
      if (!stok) {
        if (terjual) {
          return (
            <span style={{ color:T.red, fontWeight:700, display:"inline-flex", alignItems:"center", gap:3 }} title="Stok beredar saat ini 0 (kemungkinan produk sudah ditarik dari rute ini), tapi ada histori terjual di periode ini.">
              {fmt(terjual)}<span style={{ color:T.gray400 }}>/0</span> <Icon.warning size={11} strokeWidth={2.5} />
            </span>
          );
        }
        return <span style={{ color:T.gray400 }}>—</span>;
      }
      const pct = (terjual / stok) * 100;
      const warna = pct >= 50 ? T.green : pct >= 20 ? T.gold : T.red;
      return (
        <span>
          <b>{fmt(terjual)}</b><span style={{ color:T.gray400 }}>/{fmt(stok)}</span>
          {" "}<span style={{ color:warna, fontWeight:700 }}>({pct.toFixed(1)}%)</span>
        </span>
      );
    }

    function TabelPerputaran({ title, rows, labelKey, labelNama }) {
      return (
        <Card style={{ marginBottom:16 }}>
          <div style={{ fontSize:14, fontWeight:700, color:T.gray800, marginBottom:12 }}>{title}</div>
          <div style={{ overflowX:"auto" }}>
            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
              <thead>
                <tr style={{ background:T.gray50, borderBottom:`2px solid ${T.gray200}` }}>
                  <th style={{ padding:"8px 10px", textAlign:"left" }}>{labelNama}</th>
                  {produkAktif.map(p=>(
                    <th key={p.id} style={{ padding:"8px 10px", textAlign:"left" }}>{p.nama}<br/><span style={{ fontWeight:400, color:T.gray400 }}>Terjual/Beredar</span></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r,i)=>(
                  <tr key={r[labelKey]||i} style={{ borderTop:`1px solid ${T.gray100}`, background:i%2===0?T.white:T.gray50 }}>
                    <td style={{ padding:"8px 10px", fontWeight:600 }}>{r[labelNama==="Rute"?"ruteNama":"wilayahNama"]}</td>
                    {produkAktif.map(p=>(
                      <td key={p.id} style={{ padding:"8px 10px" }}>{selPerputaran(r.terjual[p.id]||0, r.stok[p.id]||0)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      );
    }

    return (
      <div>
        <Card style={{ marginBottom:16, background:T.greenLt }}>
          <div style={{ fontSize:14, fontWeight:700, color:T.gray800, marginBottom:12, display:"flex", alignItems:"center", gap:6 }}><Icon.globe size={16} strokeWidth={2} /> Keseluruhan Perusahaan</div>
          <div style={{ display:"flex", gap:24, flexWrap:"wrap" }}>
            {produkAktif.map(p=>(
              <div key={p.id}>
                <div style={{ fontSize:12, color:T.gray600, marginBottom:4 }}>{p.nama}</div>
                <div style={{ fontSize:18 }}>{selPerputaran(total.terjual[p.id]||0, total.stok[p.id]||0)}</div>
              </div>
            ))}
          </div>
        </Card>
        {bisaPilihWilayah && <TabelPerputaran title={<><Icon.wilayah size={14} style={{verticalAlign:"-2px", marginRight:5}}/>Per Wilayah</>} rows={wilayahRows} labelKey="wilayahId" labelNama="Wilayah" />}
        <TabelPerputaran title={<><Icon.rute size={14} style={{verticalAlign:"-2px", marginRight:5}}/>Per Rute</>} rows={ruteRows} labelKey="ruteId" labelNama="Rute" />
      </div>
    );
  }

  function HarianDetail() {
    return (
      <div>
        {rekapHarian.length === 0 ? (
          <Card>
            <div style={{ textAlign:"center", color:T.gray400, padding:32, fontSize:14 }}>
              <Icon.inbox size={22} strokeWidth={1.75} style={{display:"block", margin:"0 auto 8px"}} /> Tidak ada data kontrol untuk tanggal <b>{filterTanggal}</b>
              {filterWilayah && <span> di wilayah terpilih</span>}.
            </div>
          </Card>
        ) : rekapHarian.map((ruteGrp, gi) => (
          <Card key={ruteGrp.ruteId||gi} style={{ marginBottom:16 }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
              marginBottom:14, paddingBottom:10, borderBottom:`2px solid ${T.gray200}` }}>
              <div>
                <div style={{ fontSize:15, fontWeight:800, color:T.gray800, display:"flex", alignItems:"center", gap:6 }}><Icon.rute size={16} strokeWidth={2} /> {ruteGrp.ruteNama}</div>
                <div style={{ fontSize:12, color:T.gray400 }}>{ruteGrp.wilayahNama} · {ruteGrp.jumlahToko} toko</div>
              </div>
              <div style={{ textAlign:"right" }}>
                <div style={{ fontSize:14, fontWeight:800, color:T.green }}>{fmtRpDash(ruteGrp.totalRev)}</div>
                <div style={{ fontSize:12, color:T.gold }}>Bonus: {Number(ruteGrp.totalBonus)>0 ? `${fmt(ruteGrp.totalBonus)} pcs` : "-"}</div>
              </div>
            </div>
            {/* Sub-tabel detail toko */}
            <div style={{ overflowX:"auto" }}>
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                <thead>
                  <tr style={{ background:T.gray50 }}>
                    <th style={thS}>Toko</th>
                    {produkAktif.map(p=>(
                      <th key={p.id} style={thS} colSpan={2}>{p.nama}</th>
                    ))}
                    <th style={thS}>Revenue</th>
                    <th style={thS}>Status</th>
                  </tr>
                  <tr style={{ background:T.gray100 }}>
                    <th style={thS}></th>
                    {produkAktif.map(p=>(
                      <React.Fragment key={p.id}>
                        <th style={{ ...thS, color:T.gray500 }}>Stok</th>
                        <th style={{ ...thS, color:T.green }}>Jual</th>
                      </React.Fragment>
                    ))}
                    <th style={thS}></th>
                    <th style={thS}></th>
                  </tr>
                </thead>
                <tbody>
                  {ruteGrp.detail.map((k,i) => {
                    const cs = k.catatanStatus ? (CATATAN_STATUS[k.catatanStatus]||CATATAN_STATUS.manual) : null;
                    const isLuarRute = !k.tokoNama;
                    return (
                      <tr key={k.id} style={{ background:i%2===0?T.white:T.gray50, borderTop:`1px solid ${T.gray100}` }}>
                        <td style={tdS}>
                          <b>{k.tokoNama || <span style={{display:"inline-flex",alignItems:"center",gap:4}}><Icon.user size={12} strokeWidth={2}/>{k.dicatatOleh || "Tidak diketahui"}</span>}</b>
                          {isLuarRute && k.keterangan && (
                            <div style={{ fontSize:10, color:T.gray400, fontWeight:400 }}>{k.keterangan}</div>
                          )}
                        </td>
                        {produkAktif.map(p=>(
                          <React.Fragment key={p.id}>
                            <td style={{ ...tdS, textAlign:"center" }}>{isLuarRute ? "—" : fmtDash(k[`stok_${p.id}`])}</td>
                            <td style={{ ...tdS, textAlign:"center", fontWeight:700, color:T.green }}>{fmtDash(k[`terjual_${p.id}`])}</td>
                          </React.Fragment>
                        ))}
                        <td style={{ ...tdS, fontWeight:700, color:T.green, whiteSpace:"nowrap" }}>{fmtRpDash(k.totalRev)}</td>
                        <td style={tdS}>
                          {isLuarRute ? <Badge color={T.purple}><Icon.rute size={10} strokeWidth={2.5} style={{verticalAlign:"-1px", marginRight:2}}/>Luar Rute</Badge>
                              : cs ? <Badge color={cs.color} bg={cs.bg}>{cs.label}</Badge>
                              : <Badge color={T.green}><Icon.checkCircle size={10} strokeWidth={2.5} style={{verticalAlign:"-1px", marginRight:2}}/>Terjual</Badge>}
                        </td>
                      </tr>
                    );
                  })}
                  {/* Sub-total baris */}
                  <tr style={{ background:T.greenLt, borderTop:`2px solid ${T.green}33`, fontWeight:700 }}>
                    <td style={tdS}>SUBTOTAL</td>
                    {produkAktif.map(p=>(
                      <React.Fragment key={p.id}>
                        <td style={{ ...tdS, textAlign:"center" }}>{fmtDash(ruteGrp[`stok_${p.id}`])}</td>
                        <td style={{ ...tdS, textAlign:"center", color:T.green }}>{fmtDash(ruteGrp[`terjual_${p.id}`])}</td>
                      </React.Fragment>
                    ))}
                    <td style={{ ...tdS, color:T.green }}>{fmtRpDash(ruteGrp.totalRev)}</td>
                    <td style={tdS}></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        ))}
        {/* Grand total harian */}
        {rekapHarian.length > 1 && (
          <Card style={{ background:T.goldLt, border:`2px solid ${T.gold}44` }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
              <div style={{ fontSize:15, fontWeight:800, color:T.gray800, display:"flex", alignItems:"center", gap:7 }}>
                <Icon.trophy size={17} strokeWidth={2} /> TOTAL KESELURUHAN — {filterTanggal}
              </div>
              <div style={{ textAlign:"right" }}>
                <div style={{ fontSize:20, fontWeight:800, color:T.green }}>{fmtRpDash(totalRevAll)}</div>
                <div style={{ fontSize:13, color:T.gold }}>Bonus: {Number(totalBonusAll)>0 ? `${fmt(totalBonusAll)} pcs` : "-"} · {totalKunjungan} toko</div>
                {(totalTutupAll>0 || totalTidakTerjualAll>0 || totalMasalahAll>0) && (
                  <div style={{ fontSize:12, color:T.gray500, marginTop:2 }}>
                    {totalTutupAll>0 && <span style={{display:"inline-flex",alignItems:"center",gap:3}}><StatusDot color="#3B82F6"/> {totalTutupAll} toko tutup</span>}
                    {totalTutupAll>0 && (totalTidakTerjualAll>0||totalMasalahAll>0) && <span> · </span>}
                    {totalTidakTerjualAll>0 && <span style={{display:"inline-flex",alignItems:"center",gap:3}}><StatusDot color="#EAB308"/> {totalTidakTerjualAll} tidak terjual</span>}
                    {totalTidakTerjualAll>0 && totalMasalahAll>0 && <span> · </span>}
                    {totalMasalahAll>0 && <span style={{display:"inline-flex",alignItems:"center",gap:3}}><StatusDot color="#EF4444"/> {totalMasalahAll} bermasalah</span>}
                  </div>
                )}
              </div>
            </div>
          </Card>
        )}
      </div>
    );
  }

  const thS = { padding:"7px 10px", textAlign:"left", color:T.gray600, fontWeight:700, fontSize:11, whiteSpace:"nowrap", borderBottom:`1px solid ${T.gray200}` };
  const tdS = { padding:"7px 10px", color:T.gray800, verticalAlign:"middle" };

  const MODE_TABS = [
    { key:"harian",   label:"Harian/Rute", icon:Icon.calendar },
    { key:"bulanan",  label:"Bulanan", icon:Icon.calendarDays },
    { key:"kuartal",  label:"Kuartal", icon:Icon.rekap },
    { key:"tahunan",  label:"Tahunan", icon:Icon.trendingUp },
    { key:"siklus",   label:"Siklus Wilayah", icon:Icon.repeat },
    { key:"perputaran", label:"Perputaran Stok", icon:Icon.refresh },
    { key:"ranking",  label:"Ranking Toko", icon:Icon.trophy },
  ];

  return (
    <div>
      {/* Header */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:16, flexWrap:"wrap", gap:12 }}>
        <div>
          <div style={{ fontSize:18, fontWeight:700, color:T.gray800, display:"flex", alignItems:"center", gap:7 }}><Icon.rekap size={19} strokeWidth={2} /> Rekap Penjualan</div>
          <div style={{ fontSize:12, color:T.gray400 }}>Rekap otomatis dari data kontrol bulanan</div>
        </div>
        {(() => {
          // ── Kolom ekspor rekap (plain, tanpa React render) ──
          const rekapExportCols = activeCols.map(c => ({ key: c.key, label: c.label }));
          // Tambah kolom revenue formatted jika ada totalRev
          const hasTotalRev = activeCols.some(c => c.key === "totalRev");
          const finalRekapCols = hasTotalRev
            ? rekapExportCols.map(c => c.key === "totalRev" ? { ...c, key:"totalRevFmt", label:"Revenue (Rp)" } : c)
            : rekapExportCols;
          const rekapExportData = [
            ...activeData.map(row => ({
              ...row,
              totalRevFmt: hasTotalRev ? fmtRp(row.totalRev||0) : undefined,
            })),
            // Pemisah
            {},
            // Baris total
            {
              wilayahNama: "═══ TOTAL ═══",
              ruteNama: "",
              bulan: "",
              jumlahToko: totalKunjungan,
              jumlahKunjungan: totalKunjungan,
              jumlahTutup: totalTutupAll,
              jumlahTidakTerjual: totalTidakTerjualAll,
              jumlahMasalah: totalMasalahAll,
              totalRevFmt: fmtRp(totalRevAll),
              totalBonus: totalBonusAll,
              ...produkAktif.reduce((acc, p) => {
                // ⚠️ Sama seperti fix kartu ringkasan di atas: khusus mode
                // Perputaran Stok, activeData (perpRows) berisi 3 tingkat
                // baris tumpang tindih (Keseluruhan+Wilayah+Rute), jadi
                // reduce polos akan triple-count. Ambil dari
                // perputaranStok.total yang sudah benar untuk mode ini.
                acc[`stok_${p.id}`]    = isPerputaran ? (perputaranStok.total.stok[p.id]||0)    : activeData.reduce((s,r)=>s+(r[`stok_${p.id}`]||0),0);
                acc[`terjual_${p.id}`] = isPerputaran ? (perputaranStok.total.terjual[p.id]||0) : activeData.reduce((s,r)=>s+(r[`terjual_${p.id}`]||0),0);
                acc[`bonus_${p.id}`]   = isPerputaran ? 0 : activeData.reduce((s,r)=>s+(r[`bonus_${p.id}`]||0),0);
                acc[`rusak_${p.id}`]   = isPerputaran ? 0 : activeData.reduce((s,r)=>s+(r[`rusak_${p.id}`]||0),0);
                return acc;
              }, {}),
            },
            // Baris kosong
            {},
            // Ringkasan
            { wilayahNama:"RINGKASAN",             ruteNama:"",                        totalRevFmt:"", totalBonus:"" },
            { wilayahNama:"Total Revenue",             ruteNama:fmtRp(totalRevAll),         totalRevFmt:"", totalBonus:"" },
            { wilayahNama:"Total Bonus (pcs)",         ruteNama:String(totalBonusAll),      totalRevFmt:"", totalBonus:"" },
            ...(ringkasanUang ? [
              { wilayahNama:"Diterima dari Penjualan",   ruteNama:fmtRp(ringkasanUang.diterima),    totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"Piutang Timbul (kotor)",       ruteNama:fmtRp(ringkasanUang.piutangBaru), totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"  ↳ dari Setoran Kurang",   ruteNama:fmtRp(ringkasanUang.piutangSetoran),   totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"  ↳ dari Produk Rusak (Toko)",  ruteNama:fmtRp(ringkasanUang.piutangRusakToko),  totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"  ↳ dari Produk Rusak (Sales)", ruteNama:fmtRp(ringkasanUang.piutangRusakSales), totalRevFmt:"", totalBonus:"" },
              ...(sisaPiutang ? [{ wilayahNama:"Sisa Piutang (belum lunas)", ruteNama:fmtRp(sisaPiutang.sisa), totalRevFmt:"", totalBonus:"" }] : []),
              { wilayahNama:"Tagihan Lama Diterima",     ruteNama:fmtRp(ringkasanUang.tagihanLama), totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"Total Harus Disetor Sales", ruteNama:fmtRp(ringkasanUang.total),       totalRevFmt:"", totalBonus:"" },
            ] : []),
            { wilayahNama:"Jumlah Kunjungan/Toko",    ruteNama:String(totalKunjungan),     totalRevFmt:"", totalBonus:"" },
            { wilayahNama:"Toko Tutup",                ruteNama:String(totalTutupAll),       totalRevFmt:"", totalBonus:"" },
            { wilayahNama:"Toko Tidak Terjual",        ruteNama:String(totalTidakTerjualAll),totalRevFmt:"", totalBonus:"" },
            { wilayahNama:"Toko Bermasalah",           ruteNama:String(totalMasalahAll),     totalRevFmt:"", totalBonus:"" },
            { wilayahNama:"Toko Ditarik/Non-Aktif",    ruteNama:String(totalTokoDitarik),    totalRevFmt:"", totalBonus:"" },
            { wilayahNama:"Jumlah Baris Data",         ruteNama:String(activeData.length),  totalRevFmt:"", totalBonus:"" },
            // ✅ Khusus mode Siklus Wilayah: tambahan ringkasan status toko
            // selama siklus ini (lihat komentar siklusTokoSummary di atas).
            ...(mode==="siklus" ? [
              {},
              { wilayahNama:"RINGKASAN TOKO — SIKLUS INI", ruteNama:"",  totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"Jumlah Data Toko Keseluruhan",              ruteNama:String(siklusTokoSummary.totalToko),            totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"Toko Aktif saat Siklus Kontrol Berlangsung",ruteNama:String(siklusTokoSummary.aktifSaatSiklus),      totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"Toko Ditarik/Non-Aktif saat Siklus Berlangsung", ruteNama:String(siklusTokoSummary.ditarikSaatSiklus), totalRevFmt:"", totalBonus:"" },
              { wilayahNama:"Toko Aktif untuk Siklus Kontrol Berikutnya",ruteNama:String(siklusTokoSummary.aktifSiklusBerikutnya),totalRevFmt:"", totalBonus:"" },
              ...(siklusTokoSummary.adaTanpaRiwayat ? [
                { wilayahNama:"Catatan", ruteNama:"Sebagian toko belum punya riwayat tanggal status (dibuat sebelum fitur ini ada) — memakai status terkini sebagai pendekatan untuk toko tsb.", totalRevFmt:"", totalBonus:"" },
              ] : []),
            ] : []),
          ];
          return (
            <ExportMenu
              data={activeData} columns={activeCols}
              exportData={rekapExportData} exportCols={finalRekapCols}
              title={activeTitle} filename={activeFilename}
            />
          );
        })()}
      </div>

      {/* ✅ Cari Toko: cek cepat kalau curiga ada kesalahan input kontrol
          (mis. stok/terjual kelihatan janggal) — ketik nama/kode toko di
          sini, lalu di bawah langsung muncul Tab Kontrol (fitur & hak akses
          SAMA PERSIS seperti tab aslinya) yang sudah tersaring ke toko
          tersebut, sehingga entrinya bisa langsung diperiksa & diubah tanpa
          pindah tab. */}
      <div style={{ background:T.white, border:`1px solid ${T.gray200}`, borderRadius:12,
        padding:"14px 16px", marginBottom:16 }}>
        <div style={{ fontSize:13, fontWeight:800, color:T.gray800, marginBottom:2, display:"flex", alignItems:"center", gap:6 }}><Icon.search size={14} strokeWidth={2} /> Cari Toko (cek & ubah entri kontrol)</div>
        <div style={{ fontSize:11.5, color:T.gray400, marginBottom:10 }}>
          Curiga ada salah input kontrol? Cari nama/kode tokonya di sini — daftar entrinya akan muncul di bawah dan bisa langsung diubah, sama seperti di Tab Kontrol.
        </div>
        <div style={{ position:"relative" }}>
          <InputTeks
            value={cariTokoQuery}
            onCommit={setCariTokoQuery}
            placeholder="Ketik nama atau kode toko..."
            style={{ width:"100%", padding:"9px 34px 9px 12px", border:`1.5px solid ${cariTokoQuery?T.green:T.gray200}`,
              borderRadius:10, fontSize:13, fontFamily:"inherit", boxSizing:"border-box" }} />
          {cariTokoQuery && (
            <button onClick={()=>setCariTokoQuery("")} title="Hapus pencarian"
              style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)",
                border:"none", background:"transparent", color:T.gray400, display:"flex", cursor:"pointer", padding:4 }}><Icon.close size={16} strokeWidth={2} /></button>
          )}
        </div>
        {cariTokoQuery.trim() && (
          <div style={{ marginTop:14, paddingTop:14, borderTop:`1px dashed ${T.gray200}` }}>
            <TabKontrol
              db={db}
              addRecord={addRecord}
              updateRecord={updateRecord}
              deleteRecord={deleteRecord}
              save={save}
              salesWilayahIds={salesWilayahIds}
              isManajer={isManajer}
              postJurnal={postJurnal}
              voidJurnal={voidJurnal}
              createdBy={createdBy}
              harusLokasi={harusLokasi}
              harusFoto={harusFoto}
              bolehFotoToko={bolehFotoToko}
              bolehTambahToko={bolehTambahToko}
              bolehTentukanRusak={bolehTentukanRusak}
              tanpaPersetujuan={tanpaPersetujuan}
              loadedKontrolYears={loadedKontrolYears}
              availableKontrolYears={availableKontrolYears}
              initialQuery={cariTokoQuery}
              dataStillSyncing={dataStillSyncing}
            />
          </div>
        )}
      </div>

      {/* Mode Tabs — pakai CSS grid (bukan flex:1 tanpa wrap) supaya di
          layar sempit tombol otomatis pindah ke baris baru dengan lebar
          kolom yang tetap sama rata (simetris), bukan malah terdorong
          keluar dari kartu seperti sebelumnya (flex row tanpa flexWrap
          bisa overflow kalau total lebar minimum ke-7 tombol > lebar layar). */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(104px, 1fr))",
        gap:6, marginBottom:16, background:T.white, border:`1px solid ${T.gray200}`,
        borderRadius:14, padding:6, boxShadow:"0 1px 4px rgba(0,0,0,.05)" }}>
        {MODE_TABS.map(m => (
          <button key={m.key} onClick={()=>setMode(m.key)}
            style={{ padding:"9px 6px", border:"none", borderRadius:10, cursor:"pointer",
              display:"flex", flexDirection:"column", alignItems:"center", gap:3,
              fontFamily:"inherit", fontWeight:700, fontSize:12.5, lineHeight:1.25, transition:"all .15s",
              textAlign:"center", whiteSpace:"normal", wordBreak:"break-word",
              background:mode===m.key ? T.green : "transparent",
              color:mode===m.key ? "#fff" : T.gray600 }}>
            <m.icon size={15} strokeWidth={2} />
            {m.label}
          </button>
        ))}
      </div>

      {/* Filter Panel */}
      <div style={{ background:T.white, border:`1px solid ${T.gray200}`, borderRadius:12,
        padding:"14px 16px", marginBottom:16, display:"flex", gap:12, flexWrap:"wrap", alignItems:"flex-end" }}>
        
        {/* Filter Wilayah — disembunyikan untuk Sales yang wilayahnya terkunci,
            dan untuk mode Siklus (yang punya field wilayah sendiri di bawah) */}
        {mode==="siklus" ? null : !bisaPilihWilayah ? (
          <div style={{ background:T.greenLt, border:`1px solid ${T.greenMid}44`, borderRadius:10,
            padding:"8px 14px", fontSize:12, color:T.green, display:"flex", alignItems:"center", gap:8, flex:1, minWidth:160 }}>
            <Icon.lock size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> Wilayah: <b>{namaWilayah(salesWilayahIds, db.wilayah) || "Belum diatur — hubungi Admin"}</b>
          </div>
        ) : (
          <div style={{ minWidth:160, flex:1 }}>
            <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Wilayah</div>
            <select value={filterWilayah} onChange={e=>{ setFilterWilayah(e.target.value); setFilterRute(""); }}
              style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
              <option value="">{isSalesRestricted ? "Semua wilayahku" : "Semua Wilayah"}</option>
              {wilayahOpts.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        )}

        {/* Filter Siklus per Wilayah: bisa pilih LEBIH DARI 1 wilayah untuk
            digabung. ✅ Tiap wilayah punya rentang tanggal SIKLUSNYA SENDIRI
            (auto-terdeteksi dari siklus terakhir wilayah itu, tapi bisa
            digeser manual ATAU pilih chip "Siklus ke-N" lain) — supaya
            wilayah dengan jumlah siklus lebih banyak (rute pendek) tidak
            ikut "menyumbang" siklus ekstranya begitu saja saat digabung
            dengan wilayah lain yang siklusnya lebih sedikit. */}
        {mode==="siklus" && (
          <>
            {!bisaPilihWilayah ? (
              <div style={{ background:T.greenLt, border:`1px solid ${T.greenMid}44`, borderRadius:10,
                padding:"8px 14px", fontSize:12, color:T.green, display:"flex", alignItems:"center", gap:8, flex:1, minWidth:160 }}>
                <Icon.lock size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> Wilayah: <b>{namaWilayah(salesWilayahIds, db.wilayah) || "Belum diatur — hubungi Admin"}</b>
              </div>
            ) : (
              <div style={{ minWidth:220, flex:2 }}>
                <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>
                  Wilayah {filterSiklusWilayahs.length>1 && <span style={{ color:T.teal }}>({filterSiklusWilayahs.length} digabung)</span>}
                </div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                  {wilayahOpts.map(o => {
                    const active = filterSiklusWilayahs.includes(o.value);
                    return (
                      <button key={o.value} type="button"
                        onClick={() => setFilterSiklusWilayahs(prev =>
                          active ? prev.filter(id=>id!==o.value) : [...prev, o.value])}
                        style={{ padding:"6px 12px", borderRadius:99, border:`1.5px solid ${active?T.teal:T.gray200}`,
                          background:active?T.tealLt:T.white, color:active?T.teal:T.gray600,
                          fontSize:12, fontWeight:700, cursor:"pointer" }}>
                        {active && <Icon.check size={11} strokeWidth={2.5} style={{verticalAlign:"-1px", marginRight:3}} />}{o.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {filterSiklusWilayahs.length>0 && (
              <Btn variant="secondary" size="sm" onClick={resetAllSiklusRangesToLatest} icon={Icon.refresh}>
                Deteksi Ulang Otomatis (Semua)
              </Btn>
            )}
          </>
        )}

        {/* ✅ Panel siklus PER WILAYAH — muncul untuk tiap wilayah yang
            sedang dipilih di atas, baris penuh di bawah pilihan wilayah.
            Kalau sebuah wilayah punya >1 siklus terdeteksi (kasus rute
            pendek), chip "Siklus ke-N" akan muncul supaya bisa pilih siklus
            mana yang mau diikutkan wilayah itu ke dalam gabungan. */}
        {mode==="siklus" && filterSiklusWilayahs.length>0 && (
          <div style={{ width:"100%", display:"flex", flexDirection:"column", gap:8 }}>
            {filterSiklusWilayahs.map(wilId => {
              const nama = (db.wilayah||[]).find(w=>w.id===wilId)?.nama || wilId;
              const segs = siklusSegmentsPerWilayahAll[wilId] || [];
              const range = filterSiklusRanges[wilId] || { start:"", end:"" };
              return (
                <div key={wilId} style={{ border:`1px solid ${T.gray200}`, borderRadius:10, padding:"8px 12px",
                  display:"flex", flexWrap:"wrap", alignItems:"center", gap:10, background:T.gray50 || "#fafafa" }}>
                  <div style={{ fontSize:12, fontWeight:800, color:T.gray800 || T.gray600, minWidth:110 }}>{nama}</div>
                  {segs.length>1 && (
                    <div style={{ display:"flex", flexWrap:"wrap", gap:5 }}>
                      {segs.map((seg, idx) => {
                        const isActive = range.start===seg.start && range.end===seg.end;
                        return (
                          <button key={idx} type="button" onClick={() => selectSiklusSegment(wilId, seg)}
                            title={`${seg.start} s/d ${seg.end}`}
                            style={{ padding:"4px 9px", borderRadius:99, border:`1.5px solid ${isActive?T.teal:T.gray200}`,
                              background:isActive?T.tealLt:T.white, color:isActive?T.teal:T.gray600,
                              fontSize:11, fontWeight:700, cursor:"pointer" }}>
                            Siklus {idx+1}{idx===segs.length-1 ? " (terbaru)" : ""}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div>
                    <div style={{ fontSize:10, fontWeight:600, color:T.gray600, marginBottom:2 }}>Dari Tanggal</div>
                    <input type="date" value={range.start||""} onChange={e=>updateSiklusRangeField(wilId,"start",e.target.value)}
                      style={{ padding:"6px 9px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }} />
                  </div>
                  <div>
                    <div style={{ fontSize:10, fontWeight:600, color:T.gray600, marginBottom:2 }}>Sampai Tanggal</div>
                    <input type="date" value={range.end||""} onChange={e=>updateSiklusRangeField(wilId,"end",e.target.value)}
                      style={{ padding:"6px 9px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}


        {/* Filter tanggal (harian) */}
        {mode==="harian" && (
          <>
            <div style={{ minWidth:160 }}>
              <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Tanggal</div>
              <input type="date" value={filterTanggal} onChange={e=>setFilterTanggal(e.target.value)}
                style={{ padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }} />
            </div>
            <div style={{ minWidth:160, flex:1 }}>
              <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Rute</div>
              <select value={filterRute} onChange={e=>setFilterRute(e.target.value)}
                style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
                <option value="">Semua Rute</option>
                {ruteOpts.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </>
        )}

        {/* Filter bulan */}
        {mode==="bulanan" && (
          <div style={{ minWidth:160 }}>
            <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Bulan</div>
            <input type="month" value={filterBulan} onChange={e=>setFilterBulan(e.target.value)}
              style={{ padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }} />
          </div>
        )}

        {/* Filter kuartal */}
        {(mode==="kuartal" || mode==="tahunan") && (
          <div style={{ minWidth:120 }}>
            <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Tahun</div>
            <select value={filterTahun} onChange={e=>setFilterTahun(e.target.value)}
              style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
              {tahunList.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        )}
        {mode==="kuartal" && (
          <div style={{ minWidth:140 }}>
            <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Kuartal</div>
            <select value={filterKuartal} onChange={e=>setFilterKuartal(e.target.value)}
              style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
              {[["1","Q1 (Jan–Mar)"],["2","Q2 (Apr–Jun)"],["3","Q3 (Jul–Sep)"],["4","Q4 (Okt–Des)"]].map(([v,l])=>(
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </div>
        )}

        {/* Filter khusus Perputaran Stok */}
        {mode==="perputaran" && (
          <>
            <div style={{ minWidth:140 }}>
              <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Tipe Periode</div>
              <select value={perputaranPeriodeType} onChange={e=>setPerputaranPeriodeType(e.target.value)}
                style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
                <option value="bulanan">Bulanan</option>
                <option value="kuartal">Kuartal</option>
                <option value="tahunan">Tahunan</option>
              </select>
            </div>
            {perputaranPeriodeType==="bulanan" && (
              <div style={{ minWidth:160 }}>
                <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Bulan</div>
                <input type="month" value={filterBulan} onChange={e=>setFilterBulan(e.target.value)}
                  style={{ padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }} />
              </div>
            )}
            {(perputaranPeriodeType==="kuartal" || perputaranPeriodeType==="tahunan") && (
              <div style={{ minWidth:120 }}>
                <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Tahun</div>
                <select value={filterTahun} onChange={e=>setFilterTahun(e.target.value)}
                  style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
                  {tahunList.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            )}
            {perputaranPeriodeType==="kuartal" && (
              <div style={{ minWidth:140 }}>
                <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Kuartal</div>
                <select value={filterKuartal} onChange={e=>setFilterKuartal(e.target.value)}
                  style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
                  {[["1","Q1 (Jan–Mar)"],["2","Q2 (Apr–Jun)"],["3","Q3 (Jul–Sep)"],["4","Q4 (Okt–Des)"]].map(([v,l])=>(
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        {/* Filter khusus Ranking Toko */}
        {mode==="ranking" && (() => {
          const selS = { width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white };
          const lblS = { fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 };
          const chipS = (aktif) => ({ padding:"6px 12px", borderRadius:16, fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"inherit",
            border:`1.5px solid ${aktif?T.green:T.gray200}`, background:aktif?T.green:T.white, color:aktif?"#fff":T.gray700 });
          const presetTanpaJual = rankingPenjualanOp==="nol" && rankingSortDir==="desc" && rankingKunjunganOp==="semua";
          const presetTerlaris = rankingPenjualanOp==="ada" && rankingSortBy==="terjual" && rankingSortDir==="desc" && rankingKunjunganOp==="semua";
          return (
          <>
            {/* Preset cepat */}
            <div style={{ width:"100%", display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
              <button type="button" style={chipS(presetTerlaris)} onClick={()=>{ setRankingPenjualanOp("ada"); setRankingSortBy("terjual"); setRankingSortDir("desc"); setRankingKunjunganOp("semua"); }}>
                Terlaris
              </button>
              <button type="button" style={chipS(presetTanpaJual)} onClick={()=>{ setRankingPenjualanOp("nol"); setRankingSortBy("kunjungan"); setRankingSortDir("desc"); setRankingKunjunganOp("min"); setRankingKunjunganN("2"); }}>
                Tanpa Penjualan (≥2 kunjungan)
              </button>
              <button type="button" style={chipS(false)} onClick={()=>{ setRankingPenjualanOp("semua"); setRankingKunjunganOp("semua"); setRankingSortBy("terjual"); setRankingSortDir("desc"); setRankingHitung("semua"); setRankingSertakanNol(false); }}>
                Reset filter
              </button>
            </div>

            <div style={{ minWidth:160 }}>
              <div style={lblS}>Periode</div>
              <select value={rankingScope} onChange={e=>setRankingScope(e.target.value)} style={selS}>
                <option value="3bulan">3 Bulan Terakhir</option>
                <option value="6bulan">6 Bulan Terakhir</option>
                <option value="tahunIni">Tahun Ini</option>
                <option value="semua">Semua Waktu (data yang sudah dimuat)</option>
                <option value="custom">Pilih Rentang Tanggal…</option>
              </select>
            </div>
            {rankingScope==="custom" && (
              <>
                <div style={{ minWidth:140 }}>
                  <div style={lblS}>Dari Tanggal</div>
                  <input type="date" value={rankingDari} max={rankingSampai||undefined} onChange={e=>setRankingDari(e.target.value)} style={selS} />
                </div>
                <div style={{ minWidth:140 }}>
                  <div style={lblS}>Sampai Tanggal</div>
                  <input type="date" value={rankingSampai} min={rankingDari||undefined} onChange={e=>setRankingSampai(e.target.value)} style={selS} />
                </div>
              </>
            )}

            <div style={{ minWidth:150 }}>
              <div style={lblS}>Jumlah Kunjungan</div>
              <div style={{ display:"flex", gap:6 }}>
                <select value={rankingKunjunganOp} onChange={e=>setRankingKunjunganOp(e.target.value)} style={selS}>
                  <option value="semua">Semua</option>
                  <option value="tepat">Tepat</option>
                  <option value="min">Minimal</option>
                  <option value="maks">Maksimal</option>
                </select>
                {rankingKunjunganOp!=="semua" && (
                  <input type="number" inputMode="numeric" min={0} step={1} value={rankingKunjunganN} onChange={e=>setRankingKunjunganN(e.target.value)}
                    style={{ ...selS, width:64 }} aria-label="Jumlah kunjungan" />
                )}
              </div>
            </div>

            <div style={{ minWidth:170 }}>
              <div style={lblS}>Produk Terjual (pcs)</div>
              <div style={{ display:"flex", gap:6 }}>
                <select value={rankingPenjualanOp} onChange={e=>setRankingPenjualanOp(e.target.value)} style={selS}>
                  <option value="semua">Semua</option>
                  <option value="nol">Tidak ada penjualan (0)</option>
                  <option value="ada">Ada penjualan (&gt;0)</option>
                  <option value="min">Minimal</option>
                  <option value="maks">Maksimal</option>
                </select>
                {(rankingPenjualanOp==="min" || rankingPenjualanOp==="maks") && (
                  <input type="number" inputMode="numeric" min={0} step={1} value={rankingPenjualanN} onChange={e=>setRankingPenjualanN(e.target.value)}
                    style={{ ...selS, width:72 }} aria-label="Jumlah pcs terjual" />
                )}
              </div>
            </div>

            <div style={{ minWidth:160 }}>
              <div style={lblS}>Urutkan Berdasarkan</div>
              <select value={rankingSortBy} onChange={e=>setRankingSortBy(e.target.value)} style={selS}>
                <option value="terjual">Jumlah Produk Terjual</option>
                <option value="revenue">Revenue</option>
                <option value="kunjungan">Jumlah Kunjungan</option>
              </select>
            </div>
            <div style={{ minWidth:130 }}>
              <div style={lblS}>Arah</div>
              <select value={rankingSortDir} onChange={e=>setRankingSortDir(e.target.value)} style={selS}>
                <option value="desc">Tertinggi dulu</option>
                <option value="asc">Terendah dulu</option>
              </select>
            </div>

            <div style={{ minWidth:200 }}>
              <div style={lblS}>Kunjungan yang Dihitung</div>
              <select value={rankingHitung} onChange={e=>setRankingHitung(e.target.value)} style={selS}>
                <option value="semua">Semua kunjungan</option>
                <option value="buka">Hanya toko buka (tanpa Tutup/Bermasalah)</option>
              </select>
            </div>
            <label style={{ display:"flex", alignItems:"center", gap:6, fontSize:12, color:T.gray700, cursor:"pointer", alignSelf:"flex-end", paddingBottom:7 }}>
              <input type="checkbox" checked={!!rankingSertakanNol} onChange={e=>setRankingSertakanNol(e.target.checked)} />
              Sertakan toko aktif yang tidak dikunjungi (0 kunjungan)
            </label>
          </>
          );
        })()}
      </div>

      <BannerTahunBelumDimuat tahun={periodeBelumDimuatRekap} onMuat={onMuatTahun} konteks="Rekap di bawah ini" />
      {periodeArsipOverlapRekap.length > 0 && (
        <div style={{ display:"flex", gap:10, alignItems:"flex-start", padding:"12px 14px", background:T.orangeLt,
          border:`1.5px solid ${T.orange}55`, borderRadius:12, marginBottom:16 }}>
          <Icon.warning size={18} strokeWidth={2} color={T.orange} style={{ flexShrink:0, marginTop:1 }} />
          <div style={{ fontSize:12.5, color:T.gray700, lineHeight:1.5 }}>
            <b style={{ color:T.orange }}>Periode ini menyentuh tahun yang sudah diarsipkan ({periodeArsipOverlapRekap.join(", ")}).</b> Rekap
            di bawah ini <b>tidak termasuk data tahun tersebut</b> — datanya sudah dipindahkan ke Google Drive, bukan berarti tidak ada
            kunjungan/penjualan. Buka menu <b>Backup & Restore</b> untuk melihat/mengekspor arsip tahun itu.
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="gw-stat-grid">
        <StatCard label="Total Revenue" value={fmtRp(totalRevAll)} icon={Icon.wallet} color={T.green}
          pending={dataStillSyncing} pendingTitle="Data kontrol masih disinkronkan di latar belakang — Total Revenue bisa masih bertambah" />
        {/* Opsi C: laba disembunyikan dari Sales */}
        {!isSalesRestricted && (
          <StatCard label={labaLabelRekap} value={fmtRp(labaBersihAll)} icon={Icon.rekap} color={T.gold}
            pending={dataStillSyncing} pendingTitle="Dihitung dari Total Revenue yang masih disinkronkan" />
        )}
        <StatCard label={mode==="harian"?"Toko":"Kunjungan"} value={totalKunjungan} icon={Icon.toko} color={T.blue}
          pending={dataStillSyncing} />
        <StatCard label="Total Bonus" value={`${fmt(totalBonusAll)} pcs`} icon={Icon.gift} color={T.orange}
          pending={dataStillSyncing} />
        {produkAktif.map(p => (
          <StatCard key={p.id}
            label={`Jual ${p.nama}`}
            value={`${fmt(isPerputaran ? (perputaranStok.total.terjual[p.id]||0) : activeData.reduce((s,r)=>s+(r[`terjual_${p.id}`]||0),0))} pcs`}
            icon={Icon.produk} color={T.purple} />
        ))}
      </div>
      {/* ✅ Ringkasan Uang — sama dengan kartu di Tab Kontrol, tapi sesuai periode/filter Rekap */}
      {ringkasanUang && ringkasanUang.n > 0 && (
        <>
          <div style={{ fontSize:12, fontWeight:700, color:T.gray600, margin:"2px 0 6px", display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
            <Icon.wallet size={13} strokeWidth={2}/> Ringkasan Uang (sesuai periode & filter) · {ringkasanUang.n} kunjungan
            <span style={{ color:T.gray400, fontWeight:600 }}>· termasuk Penjualan Luar Rute (dianggap diterima penuh) · entri menunggu/ditolak tidak dihitung</span>
          </div>
          <div className="gw-stat-grid">
            <StatCard label="Diterima dari Penjualan" value={fmtRp(ringkasanUang.diterima)}
              sub="nominal setoran (pas bila kosong)" icon={Icon.wallet} color={T.green}
              pending={dataStillSyncing} pendingTitle="Data kontrol masih disinkronkan di latar belakang — angka bisa masih bertambah" />
            <StatCard label="Piutang Timbul (kotor)" value={fmtRp(ringkasanUang.piutangBaru)}
              sub={ringkasanUang.piutangRusak > 0
                ? `setoran kurang ${fmtRp(ringkasanUang.piutangSetoran)} + produk rusak ${fmtRp(ringkasanUang.piutangRusak)} (toko ${fmtRp(ringkasanUang.piutangRusakToko)} · sales ${fmtRp(ringkasanUang.piutangRusakSales)})`
                : "setoran kurang dari nilai penjualan"}
              icon={Icon.warning} color={T.orange}
              pending={dataStillSyncing} />
            {sisaPiutang && (
              <StatCard label="Sisa Piutang (belum lunas)" value={fmtRp(sisaPiutang.sisa)}
                sub={`${sisaPiutang.nBelumLunas} belum lunas · sudah dibayar ${fmtRp(sisaPiutang.terbayar)}`
                  + (sisaPiutang.terbayarLain > 0 ? ` (lewat Tagih/Neraca ${fmtRp(sisaPiutang.terbayarLain)})` : "")
                  + (piutangBelumTercatat > 0 ? ` · ${fmtRp(piutangBelumTercatat)} belum tercatat di Neraca` : "")}
                icon={Icon.scale || Icon.warning} color={T.red}
                pending={dataStillSyncing} pendingTitle="Piutang masih disinkronkan — angka bisa berubah" />
            )}
            <StatCard label="Tagihan Lama Diterima" value={fmtRp(ringkasanUang.tagihanLama)}
              sub={`${ringkasanUang.nTagihan} kunjungan`} icon={Icon.checkCircle} color={T.blue}
              pending={dataStillSyncing} />
            <StatCard label="Total Harus Disetor Sales" value={fmtRp(ringkasanUang.total)}
              sub={ringkasanUang.piutangRusakSales > 0 ? "diterima + tagihan lama + rusak ditanggung sales" : "diterima + tagihan lama"} icon={Icon.wallet} color={T.green}
              pending={dataStillSyncing} />
          </div>
          {sisaPiutang && (sisaPiutang.manual.n > 0 || sisaPiutang.manual.nDikecualikanFilter > 0) && (
            <div style={{ fontSize:11, color:T.gray500, margin:"6px 2px 0", lineHeight:1.5 }}>
              Piutang manual Toko/Konsinyasi di Neraca (dicatat tanpa kunjungan, semua periode, tidak masuk "Piutang Timbul"):{" "}
              <b>{sisaPiutang.manual.n} entri · sisa {fmtRp(sisaPiutang.manual.sisa)}</b>
              {sisaPiutang.manual.nTanpaWilayah > 0 && ` · ${sisaPiutang.manual.nTanpaWilayah} entri belum diberi wilayah/rute (isi lewat Edit di Neraca → Hutang/Piutang)`}
              {sisaPiutang.manual.nDikecualikanFilter > 0 && ` · ${sisaPiutang.manual.nDikecualikanFilter} entri wilayah/rute lain tidak ikut filter`}
            </div>
          )}
        </>
      )}
      {/* ✅ Ringkasan Toko khusus mode Siklus Wilayah (sama persis dengan
          bagian "📦 RINGKASAN TOKO — SIKLUS INI" di hasil ekspor) — supaya
          Admin/Manajer bisa langsung lihat di layar tanpa harus ekspor dulu. */}
      {mode==="siklus" && filterSiklusWilayahs.length>0 && (
        <div className="gw-stat-grid">
          <StatCard label="Jumlah Data Toko Keseluruhan" value={fmt(siklusTokoSummary.totalToko)} icon={Icon.package} color={T.gray600} />
          <StatCard label="Toko Aktif saat Siklus Berlangsung" value={fmt(siklusTokoSummary.aktifSaatSiklus)} icon={Icon.checkCircle} color={T.green} />
          <StatCard label="Toko Ditarik/Non-Aktif saat Siklus" value={fmt(siklusTokoSummary.ditarikSaatSiklus)} icon={Icon.arrowDown} color={T.red} />
          <StatCard label="Toko Aktif utk Siklus Berikutnya" value={fmt(siklusTokoSummary.aktifSiklusBerikutnya)} icon={Icon.skip} color={T.blue} />
        </div>
      )}
      {mode==="siklus" && filterSiklusWilayahs.length>0 && siklusTokoSummary.adaTanpaRiwayat && (
        <div style={{ fontSize:11, color:T.gray500, marginTop:-8, marginBottom:16 }}>
          <Icon.idea size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> Sebagian toko belum punya riwayat tanggal status (dibuat/diubah sebelum fitur ini ada) — untuk toko tsb dipakai status terkini sebagai pendekatan.
        </div>
      )}
      {/* ℹ️ Ranking Toko dihitung per-toko, jadi Penjualan Luar Rute (toko
          tidak diketahui) tidak ikut masuk di sini — beda cakupan dengan
          badge "Rev" di header yang mencakup seluruh perusahaan. Ini bukan
          data tidak sinkron, cuma beda cakupan; catatan ini supaya jelas. */}
      {mode==="ranking" && (
        <div style={{ fontSize:11, color:T.gray500, marginTop:-8, marginBottom:16 }}>
          <Icon.idea size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> Total di atas hanya mencakup penjualan yang terikat ke toko tertentu. Penjualan Luar Rute (toko tidak diketahui) tidak dihitung di sini, sehingga totalnya bisa lebih kecil dari badge "Rev" di header.
        </div>
      )}
      {mode==="ranking" && (
        <div style={{ fontSize:11, color:T.gray500, marginTop:-8, marginBottom:16 }}>
          <Icon.idea size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> 1 kunjungan = 1 entri kontrol toko pada periode terpilih. Kontrol <b>pertama</b> sebuah toko
          umumnya hanya mencatat stok awal (terjual 0), jadi toko baru dengan 1 kunjungan tanpa penjualan belum tentu "tidak laku". Kolom <b>Nol Beruntun</b> =
          jumlah kunjungan terbaru berturut-turut yang tidak ada penjualan.
        </div>
      )}

      {/* Title Banner */}
      <div style={{ background:T.green, borderRadius:12, padding:"12px 18px", marginBottom:14,
        display:"flex", justifyContent:"space-between", alignItems:"center" }}>
        <div style={{ color:"#fff", fontWeight:800, fontSize:15 }}>{activeTitle}</div>
        <div style={{ color:"rgba(255,255,255,.8)", fontSize:12 }}>
          {activeData.length} {mode==="ranking"?"toko":"kelompok"} · {fmt(totalKunjungan)} {mode==="harian"?"toko":"kunjungan"}{mode==="ranking" ? ` · ${fmt(rankingTanpaPenjualan)} tanpa penjualan` : ""}
        </div>
      </div>

      {/* Content */}
      {mode==="harian" ? (
        <HarianDetail />
      ) : mode==="perputaran" ? (
        <PerputaranDetail />
      ) : (
        activeData.length === 0 ? (
          <Card>
            <div style={{ textAlign:"center", color:T.gray400, padding:32, fontSize:14 }}>
              <Icon.inbox size={20} strokeWidth={1.75} style={{verticalAlign:"-4px", marginRight:6}} /> Tidak ada data untuk periode ini.
            </div>
          </Card>
        ) : (
          <>
            <Card padding={0}>
              <Table columns={activeCols} data={activeData} />
            </Card>
            {/* Grand Total Row */}
            <Card style={{ background:T.goldLt, border:`2px solid ${T.gold}44`, marginTop:12 }}>
              <div style={{ display:"flex", flexWrap:"wrap", gap:24, alignItems:"center" }}>
                <div style={{ fontSize:15, fontWeight:800, color:T.gray800, display:"flex", alignItems:"center", gap:6 }}><Icon.trophy size={17} strokeWidth={2} /> GRAND TOTAL</div>
                <div>
                  <div style={{ fontSize:11, color:T.gray500 }}>Total Revenue</div>
                  <div style={{ fontSize:18, fontWeight:800, color:T.green }}>{fmtRp(totalRevAll)}</div>
                </div>
                {!isSalesRestricted && (
                  <div>
                    <div style={{ fontSize:11, color:T.gray500 }}>{labaLabelRekap}</div>
                    <div style={{ fontSize:18, fontWeight:800, color:T.gold }}>{fmtRp(labaBersihAll)}</div>
                  </div>
                )}
                <div>
                  <div style={{ fontSize:11, color:T.gray500 }}>Total Kunjungan</div>
                  <div style={{ fontSize:18, fontWeight:800, color:T.blue }}>{totalKunjungan}</div>
                </div>
                {produkAktif.map(p=>(
                  <div key={p.id}>
                    <div style={{ fontSize:11, color:T.gray500 }}>Jual {p.nama}</div>
                    <div style={{ fontSize:16, fontWeight:700, color:T.purple }}>
                      {fmt(activeData.reduce((s,r)=>s+(r[`terjual_${p.id}`]||0),0))} pcs
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </>
        )
      )}

      {/* Panel tambahan khusus mode Ranking: toko konsisten terjual berturut-turut */}
      {mode==="ranking" && (
        <Card style={{ marginTop:16 }}>
          <div style={{ fontSize:15, fontWeight:800, color:T.gray800, marginBottom:4 }}>
            <Icon.flame size={15} strokeWidth={2} style={{verticalAlign:"-3px", marginRight:6}} /> Toko Konsisten Terjual ≥{KONSISTEN_MIN_BULAN} Bulan Berturut-turut
          </div>
          <div style={{ fontSize:12, color:T.gray400, marginBottom:14 }}>
            Dihitung dari SELURUH data kontrol yang sudah dimuat (tidak terikat periode di atas) — toko dengan
            deretan bulan tanpa jeda yang selalu ada penjualan (&gt;0 pcs terjual).
          </div>
          {rankingKonsisten.length === 0 ? (
            <div style={{ textAlign:"center", color:T.gray400, padding:24, fontSize:13 }}>
              <Icon.inbox size={16} strokeWidth={1.75} style={{verticalAlign:"-3px", marginRight:6}} /> Belum ada toko dengan streak ≥{KONSISTEN_MIN_BULAN} bulan berturut-turut
              {filterWilayah ? " di wilayah terpilih" : ""}.
            </div>
          ) : (
            <div style={{ overflowX:"auto" }}>
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                <thead>
                  <tr style={{ background:T.gray50 }}>
                    <th style={thS}>#</th>
                    <th style={thS}>Toko</th>
                    <th style={thS}>Rute</th>
                    <th style={thS}>Wilayah</th>
                    <th style={thS}>Streak Terpanjang</th>
                    <th style={thS}>Total Bulan Terjual</th>
                    <th style={thS}>Bulan Terakhir Terjual</th>
                  </tr>
                </thead>
                <tbody>
                  {rankingKonsisten.map((r, i) => (
                    <tr key={r.tokoId} style={{ background:i%2===0?T.white:T.gray50, borderTop:`1px solid ${T.gray100}` }}>
                      <td style={tdS}>{i<3 ? [<Icon.trophy key="t" size={14} strokeWidth={2}/>,<Icon.medal key="m" size={14} strokeWidth={2}/>,<Icon.award key="a" size={14} strokeWidth={2}/>][i] : i+1}</td>
                      <td style={tdS}><b>{r.tokoNama}</b></td>
                      <td style={tdS}>{r.ruteNama}</td>
                      <td style={tdS}><Badge color={T.green}>{r.wilayahNama}</Badge></td>
                      <td style={tdS}><b style={{ color:T.orange }}>{r.streakTerpanjang} bulan</b></td>
                      <td style={tdS}>{r.totalBulanTerjual} bulan</td>
                      <td style={tdS}>{r.bulanTerakhir}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}


// ─────────────────────────────────────────────
//  TAB BAGI HASIL — Simulasi Akuntansi Lengkap
// ─────────────────────────────────────────────

// ✅ PERFORMA: lihat komentar di Dashboard.jsx untuk alasan React.memo di sini.
export const TabRekap = React.memo(TabRekapImpl);
