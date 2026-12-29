import React, { useCallback, useMemo, useState } from "react";
import { Badge, Btn, BulkActionBar, Card, ExportMenu, FilterBar, ImportMenu, Input, InputTeks, Modal, SearchableSelect, Table } from "../../components/ui";
import { fmt, fmtRp, nextKodeCounter, genUniqueId, naturalCompare, normTxt, sortByNama, sortProdukByUrutan, nilaiInput, tglLokal } from "../../lib/format";
import { downloadTokoTemplate } from "../../lib/importUtils";
import { appendStatusHistory, auditStokAwalToko, buatEntriStokAwalToko, buildProdukFlagUpdates, recalcTokoStok } from "../../lib/dataHelpers";
import { periksaSelisihStok } from "../../lib/selisihStok";
import { CATATAN_STATUS, T } from "../../theme/tokens";
import { namaWilayah } from "../../lib/wilayahAkses";
import { usePersistedState } from "../../hooks/usePersistedState";
import { Icon } from "../../theme/icons.jsx";
import { FotoTokoModal, FotoTokoBaruInput } from "../../components/FotoKunjungan";
import { fotoAktif, tambahFotoTokoAntrean } from "../../lib/fotoKunjungan";

// ✅ CODE-SPLITTING: autoUpgradeBaruToAktif() dipindah ke src/lib/dataHelpers.js
// supaya App.jsx bisa memanggilnya tanpa memuat komponen TabToko yang berat.

function TabTokoImpl({ db, addRecord, updateRecord, deleteRecord, save, salesWilayahIds, isSalesRestricted, bolehFotoToko, bolehUbahNamaToko, bolehPindahRuteToko, bolehTambahToko, createdBy, tanpaPersetujuan }) {
  const butuhPersetujuan = isSalesRestricted && !tanpaPersetujuan;
  // Foto master toko: Admin/Manajer selalu boleh; Sales hanya kalau Admin memberi izin (pengguna.bolehFotoToko).
  const bisaUbahFoto = !isSalesRestricted || !!bolehFotoToko;
  // Ubah data toko oleh Sales: hanya jika Admin memberi izin (pengguna.bolehUbahNamaToko / bolehPindahRuteToko).
  // Modal kecil ini HANYA menulis field yang diizinkan (nama dan/atau ruteId) — rules v21/v22 tidak membuka
  // field lain untuk Sales, dan rute tujuan wajib di wilayah kerjanya. Admin/Manajer tetap lewat Edit Toko.
  const bisaEditSales = !!bolehUbahNamaToko || !!bolehPindahRuteToko;
  // Tambah toko baru: Admin/Manajer selalu boleh; Sales hanya kalau Admin memberi izin (pengguna.bolehTambahToko),
  // dan HANYA ke rute di wilayah tugasnya (rules v23 menolak selain itu). Sales tidak bisa membuat toko Non-Aktif.
  const bisaTambahToko = !isSalesRestricted || !!bolehTambahToko;
  // Sales boleh memegang beberapa wilayah; di luar itu toko/rute/wilayah tidak ditampilkan sama sekali.
  const bolehWilayah = useCallback(
    (wilayahId) => !isSalesRestricted || salesWilayahIds.includes(wilayahId),
    [isSalesRestricted, salesWilayahIds]);
  const [salesModal, setSalesModal] = useState(null); // { id, nama, ruteId, namaBaru, ruteBaru }
  function openUbahSales(row) { setSalesModal({ id: row.id, nama: row.nama, ruteId: row.ruteId, namaBaru: row.nama, ruteBaru: row.ruteId }); }
  function submitUbahSales() {
    const m = salesModal;
    const patch = {};
    if (bolehUbahNamaToko) {
      const baru = String(m.namaBaru || "").trim().replace(/\s+/g, " ");
      if (!baru) return alert("Nama toko wajib diisi");
      if (baru.length > 200) return alert("Nama toko terlalu panjang (maks 200 karakter)");
      if (baru !== m.nama) patch.nama = baru;
    }
    if (bolehPindahRuteToko && m.ruteBaru && m.ruteBaru !== m.ruteId) {
      const ruteTujuan = (db.rute||[]).find(r => r.id === m.ruteBaru);
      if (!ruteTujuan || !bolehWilayah(ruteTujuan.wilayahId)) return alert("Rute tujuan harus di wilayah kerjamu.");
      patch.ruteId = m.ruteBaru;
    }
    if (!Object.keys(patch).length) { setSalesModal(null); return; }
    const namaAkhir = patch.nama ?? m.nama, ruteAkhir = patch.ruteId ?? m.ruteId;
    const isDup = (db.toko||[]).some(t => normTxt(t.nama) === normTxt(namaAkhir) && t.ruteId === ruteAkhir && t.id !== m.id);
    if (isDup) return alert(`Toko "${namaAkhir}" sudah terdaftar di rute tujuan. Data TIDAK tersimpan.`);
    if (patch.ruteId) {
      const namaRute = (db.rute||[]).find(r => r.id === patch.ruteId)?.nama || "";
      if (!window.confirm(`Pindahkan toko "${namaAkhir}" ke rute "${namaRute}"?`)) return;
    }
    updateRecord("toko", m.id, patch);
    setSalesModal(null);
  }
  const [fotoModalId, setFotoModalId] = useState(null);
  // Foto untuk toko BARU (File mentah) — state terpisah dari `form` supaya File tidak ikut tersimpan ke RTDB.
  const [fotoTokoBaru, setFotoTokoBaru] = useState(null);
  const [modal, setModal] = useState(null);
  const [stokModal, setStokModal] = useState(null);
  const [form, setForm] = useState({ nama:"", ruteId:"", status:"Aktif", produkIds:[], catatan:"" });
  const [formWilayahId, setFormWilayahId] = useState(""); // wilayah filter di form toko
  const [stokForm, setStokForm] = useState({});
  // ✅ PERSISTEN: filter tetap sama setelah refresh / app dibuka ulang.
  const [filter, setFilter] = usePersistedState("toko.filter", { q:"", ruteId:"", wilayahId:"", status:"", produkId:"", riwayat:"" });
  // Filter untuk panel Daftar Stok Produk
  const [stokFilter, setStokFilter] = usePersistedState("toko.stokFilter", { q:"", ruteId:"", wilayahId:"", produkId:"" });
  // ✅ Filter yang tersimpan bisa "sisa" sesi Admin di perangkat yang sama, atau wilayah Sales
  // sudah diubah Admin — kosongkan pilihan di luar wilayahnya supaya tabel tidak kosong tanpa sebab.
  React.useEffect(() => {
    if (!isSalesRestricted) return;
    const bersihkan = (f) => {
      const rute = f.ruteId ? (db.rute||[]).find(r => r.id === f.ruteId) : null;
      const wilayahSalah = f.wilayahId && !bolehWilayah(f.wilayahId);
      const ruteSalah = rute && !bolehWilayah(rute.wilayahId);
      return wilayahSalah || ruteSalah ? { ...f, ...(wilayahSalah ? { wilayahId:"" } : {}), ruteId:"" } : f;
    };
    setFilter(bersihkan);
    setStokFilter(bersihkan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSalesRestricted, bolehWilayah, db.rute]);
  const [showStokPanel, setShowStokPanel] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  // ✅ Pindah Rute Massal: migrasi banyak toko sekaligus ke rute lain lewat
  // ceklis (mis. saat rute lama dipecah/digabung, atau toko-toko dipindah
  // ke sales/rute baru) — sebelumnya cuma bisa satu-satu lewat Edit Toko.
  const [pindahRuteModal, setPindahRuteModal] = useState(false);
  const [pindahRuteWilayahId, setPindahRuteWilayahId] = useState(""); // filter wilayah di modal
  const [pindahRuteTarget, setPindahRuteTarget] = useState("");
  // ✅ ALAT PERBAIKAN (audit, dilaporkan lewat screenshot — banyak toko beda
  // kebagian "kode" tampilan yang identik akibat bug lama di nextKodeCounter
  // (dulu genId) yang sudah diperbaiki di format.js. Ini alat SEKALI PAKAI
  // untuk merapikan data yang SUDAH TERLANJUR tersimpan dengan kode
  // duplikat SEBELUM perbaikan itu — bukan bagian dari alur normal.
  const [fixKodeModal, setFixKodeModal] = useState(null); // { fixList, totalGrup }
  // ✅ Audit stok awal toko LAMA (sebelum perbaikan "stok awal punya catatan
  // sendiri"). Toko yang sudah pernah dikontrol tidak terdampak. Yang aman
  // (belum dikontrol, belum ada penyesuaian) dicatat tanpa mengubah angka
  // stok; yang sudah terlanjur ada penyesuaian hanya DILAPORKAN — angka asli
  // yang diketik dulu sudah tertimpa, tidak bisa ditebak otomatis.
  function auditStokAwal() {
    const { aman, tinjau, dilewati } = auditStokAwalToko(db, produkAktif);
    if (aman.length === 0 && tinjau.length === 0 && dilewati.length === 0) {
      alert("Audit Stok Awal: tidak ada toko yang perlu dicatat atau ditinjau.");
      return;
    }
    const daftar = (arr) => arr.slice(0, 15).map(x => `• ${x.toko.nama} (${x.toko.kode || x.toko.id})`).join("\n")
      + (arr.length > 15 ? `\n… dan ${arr.length - 15} lainnya` : "");
    let pesan = "AUDIT STOK AWAL TOKO\n\n";
    pesan += `• ${aman.length} toko AMAN dicatat (belum pernah dikontrol & belum ada penyesuaian) — angka stok TIDAK berubah.\n`;
    pesan += `• ${tinjau.length} toko PERLU DITINJAU (belum pernah dikontrol tapi sudah ada penyesuaian — stok mungkin sudah salah hitung).\n`;
    if (dilewati.length) pesan += `• ${dilewati.length} toko dilewati (riwayat kontrol mungkin ada di tahun yang belum dimuat).\n`;
    if (tinjau.length) pesan += `\nPerlu ditinjau (cek lewat "Update Stok Awal"):\n${daftar(tinjau)}\n`;
    if (aman.length === 0) { alert(pesan); return; }
    if (!confirm(`${pesan}\nCatat stok awal untuk ${aman.length} toko yang aman sekarang?`)) return;
    aman.forEach(({ toko, stok }) => {
      const e = buatEntriStokAwalToko({
        tokoId: toko.id, tanggal: toko.tanggalMasuk || tglLokal(), stok, produkAktif, sales: false,
        dicatatOleh: "Sistem (audit stok awal)",
        catatan: "Stok awal toko lama dicatat otomatis oleh Audit Stok Awal — angka stok di Master Toko tidak diubah.",
      });
      if (e) addRecord("penyesuaian", e);
    });
    alert(`${aman.length} toko berhasil dicatat stok awalnya.`);
  }

  const [laporanStok, setLaporanStok] = useState(null);

  function scanDuplicateKode() {
    const byKode = {};
    (db.toko||[]).forEach(t => { const k = t.kode || ""; if (k) (byKode[k] = byKode[k]||[]).push(t); });
    const dupGroups = Object.entries(byKode).filter(([,list]) => list.length > 1);
    if (dupGroups.length === 0) { alert("Tidak ditemukan toko dengan kode duplikat. Data sudah bersih."); return; }
    // Dalam tiap grup yang kodenya sama, toko yang PALING DULU didaftarkan
    // (tanggalMasuk paling awal) kodenya DIPERTAHANKAN apa adanya — cuma
    // toko ke-2, ke-3, dst dalam grup yang sama yang diberi kode baru.
    let runningList = [...(db.toko||[])];
    const fixList = [];
    dupGroups.forEach(([kodeLama, list]) => {
      const sorted = [...list].sort((a,b) =>
        (a.tanggalMasuk||"9999-99-99").localeCompare(b.tanggalMasuk||"9999-99-99") || String(a.id).localeCompare(String(b.id)));
      sorted.slice(1).forEach(t => {
        const ruteObj = (db.rute||[]).find(r=>r.id===t.ruteId);
        const prefix = ruteObj ? "GW-"+ruteObj.nama.slice(0,3).toUpperCase()+"-" : "GW-XXX-";
        const nomor = nextKodeCounter(runningList);
        const kodeBaru = prefix + String(nomor).padStart(3,"0");
        fixList.push({ id:t.id, nama:t.nama, ruteNama: ruteObj?.nama||"—", kodeLama, kodeBaru });
        // "seolah-olah" toko ini sudah punya kode baru itu, supaya toko
        // berikutnya yang diperbaiki dalam scan yang sama tidak dapat
        // nomor yang sama juga.
        runningList = runningList.map(x => x.id===t.id ? {...x, kode:kodeBaru} : x);
      });
    });
    setFixKodeModal({ fixList, totalGrup: dupGroups.length });
  }
  function terapkanFixKode() {
    if (!fixKodeModal) return;
    fixKodeModal.fixList.forEach(f => updateRecord("toko", f.id, { kode: f.kodeBaru }));
    setFixKodeModal(null);
    alert(`Selesai — ${fixKodeModal.fixList.length} toko sudah diberi kode baru yang unik.`);
  }
  const f = (k,v) => setForm(p=>({...p,[k]:v}));

  function toggleSelect(id) {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id]);
  }
  function toggleSelectAll(rows, allChecked) {
    if (allChecked) setSelectedIds(prev => prev.filter(id => !rows.find(r=>r.id===id)));
    else setSelectedIds(prev => [...new Set([...prev, ...rows.map(r=>r.id)])]);
  }
  function deleteSelected() {
    if (!confirm(`Hapus ${selectedIds.length} toko terpilih? Tindakan ini permanen.`)) return;
    selectedIds.forEach(id => deleteRecord("toko", id));
    setSelectedIds([]);
  }
  function openPindahRuteMassal() {
    setPindahRuteWilayahId("");
    setPindahRuteTarget("");
    setPindahRuteModal(true);
  }
  function submitPindahRuteMassal() {
    if (!pindahRuteTarget) return alert("Pilih rute tujuan terlebih dahulu");
    const ruteTujuan = (db.rute||[]).find(r=>r.id===pindahRuteTarget);
    if (!confirm(`Pindahkan ${selectedIds.length} toko terpilih ke rute "${ruteTujuan?.nama||""}"?`)) return;
    // ✅ FIX: sebelumnya baris ini memakai save({ ...db, toko: newToko }),
    // yang menulis ULANG SELURUH tabel toko sebagai satu set() raksasa —
    // rawan gagal total kalau ada SATU SAJA toko (di luar yang dipindah)
    // dengan field yang tidak lolos .validate Firebase. Sekarang hanya toko
    // yang benar-benar dipindah rutenya yang dikirim, satu per satu.
    selectedIds.forEach(id => updateRecord("toko", id, { ruteId: pindahRuteTarget }));
    setPindahRuteModal(false);
    setSelectedIds([]);
  }

  // ⚡ OPTIMISASI PERFORMA (data toko ~5.000 baris): versi sebelumnya
  // memakai `.find()` di dalam `.map()` untuk mencari rute/wilayah TIAP
  // baris toko — O(toko × rute), dan dependensi `[db]` berarti hitung ulang
  // SEMUA 5.000 baris ini setiap kali TABEL APA PUN berubah (bukan cuma
  // toko/rute/wilayah — edit 1 produk pun ikut memicu). Sama seperti bug
  // yang sudah diperbaiki di useAnalytics.js & TabKontrol.jsx, diganti ke
  // Map lookup O(1) + dependensi dipersempit ke tabel yang benar-benar
  // dipakai di sini.
  const ruteByIdToko = useMemo(() => new Map((db.rute||[]).map(r => [r.id, r])), [db.rute]);
  const wilayahByIdToko = useMemo(() => new Map((db.wilayah||[]).map(w => [w.id, w])), [db.wilayah]);
  const enriched = useMemo(() => (db.toko||[]).map(t => {
    const rute = ruteByIdToko.get(t.ruteId) || null;
    const wilayah = rute ? (wilayahByIdToko.get(rute.wilayahId) || null) : null;
    return { ...t, ruteNama:rute?.nama||"—", wilayahNama:wilayah?.nama||"—", wilayahId:wilayah?.id||"" };
  }), [db.toko, ruteByIdToko, wilayahByIdToko]);

  // Urutkan Master Toko berdasarkan abjad Nama Toko sebagai default,
  // agar lebih mudah dicari/diinput meski data terus bertambah.
  const sorted = useMemo(() => sortByNama(enriched.filter(t => bolehWilayah(t.wilayahId))), [enriched, bolehWilayah]);

  // Riwayat "Bermasalah" per toko: definisi SAMA dengan badge "Pernah Bermasalah" di
  // modal Tambah Kontrol — entri kontrol mana pun (kapan pun) berstatus "masalah".
  // Hanya mencakup tahun kontrol yang masih ada di database aktif (tahun yang sudah
  // diarsipkan ke Drive tidak ikut terhitung).
  const masalahByToko = useMemo(() => {
    const m = new Map();
    (db.kontrol||[]).forEach(k => {
      if (k.catatanStatus !== "masalah" || !k.tokoId) return;
      const tgl = k.tanggal || "";
      const cur = m.get(k.tokoId);
      if (!cur) m.set(k.tokoId, { n:1, terakhir:tgl });
      else { cur.n++; if (tgl > cur.terakhir) cur.terakhir = tgl; }
    });
    return m;
  }, [db.kontrol]);

  const data = useMemo(() => sorted.filter(t =>
    (!filter.q || t.nama.toLowerCase().includes(filter.q.toLowerCase()) || t.kode?.toLowerCase().includes(filter.q.toLowerCase())) &&
    (!filter.ruteId || t.ruteId===filter.ruteId) &&
    (!filter.wilayahId || t.wilayahId===filter.wilayahId) &&
    (!filter.status || t.status===filter.status) &&
    (!filter.produkId || t[`produk_${filter.produkId}`]) && // hanya toko yang dititipkan produk ini
    (filter.riwayat !== "bermasalah" || masalahByToko.has(t.id)) && // hanya toko yang pernah berstatus Bermasalah
    (filter.riwayat !== "aman" || !masalahByToko.has(t.id)) // hanya toko yang tidak pernah Bermasalah
  ), [sorted, filter, masalahByToko]);

  const produkAktif = useMemo(() => sortProdukByUrutan((db.produk||[]).filter(p=>p.aktif!==false)), [db.produk]);
  // Opsi dropdown untuk filter "Produk" — daftar produk aktif, terurut abjad,
  // dipakai untuk menyaring toko berdasarkan produk yang dititipkan di sana
  // (flag produk_<id> === true pada masing-masing toko).
  const produkOptsForFilter = useMemo(() =>
    sortByNama(produkAktif).map(p=>({ value:p.id, label:p.nama }))
  , [produkAktif]);

  function openAdd() {
    if (isSalesRestricted && !bisaTambahToko) return; // jaga-jaga: tombol memang tidak tampil tanpa izin
    setForm({ nama:"", ruteId:"", status:"Aktif", produkIds:[], catatan:"" });
    setFormWilayahId("");
    setFotoTokoBaru(null);
    setModal("add");
  }
  function openEdit(row) {
    const produkIds = produkAktif.filter(p=>row[`produk_${p.id}`]).map(p=>p.id);
    // Set wilayah filter sesuai rute toko yang sedang diedit
    const ruteObj = (db.rute||[]).find(r=>r.id===row.ruteId);
    setFormWilayahId(ruteObj?.wilayahId || "");
    setForm({ ...row, produkIds });
    setFotoTokoBaru(null);
    setModal("edit");
  }
  function submit() {
    if (!form.nama || !form.ruteId) return alert("Nama & Rute wajib diisi");
    if (isSalesRestricted) {
      // Sales: hanya boleh MENAMBAH (bukan edit penuh) dan hanya ke rute di wilayah tugasnya.
      // Server (rules v23) menolak selain itu; cek ini supaya pesannya jelas, bukan "tidak ada izin".
      if (modal !== "add" || !bolehTambahToko) return alert("Kamu tidak punya izin menambah toko. Hubungi Admin.");
      const ruteSales = (db.rute||[]).find(r=>r.id===form.ruteId);
      if (!ruteSales || !bolehWilayah(ruteSales.wilayahId)) return alert("Sebagai Sales, kamu hanya boleh menambahkan toko di rute wilayahmu sendiri.");
      if (form.status !== "Aktif" && form.status !== "Baru") return alert("Status awal toko harus Aktif atau Baru.");
    }
    // Validasi duplikat toko: nama toko yang sama (tidak case-sensitive) DI
    // DALAM rute yang sama dengan data yang sudah ada tidak boleh disimpan.
    const isDup = (db.toko||[]).some(t =>
      normTxt(t.nama) === normTxt(form.nama) && t.ruteId === form.ruteId && t.id !== form.id
    );
    if (isDup) {
      alert(`Nama toko "${form.nama}" sudah terdaftar di rute ini pada data sebelumnya.\n\nData TIDAK tersimpan. Mohon isi ulang dengan nama toko yang berbeda (atau periksa kembali apakah ini toko duplikat).`);
      return;
    }
    const ruteObj = (db.rute||[]).find(r=>r.id===form.ruteId);
    const prefix = ruteObj ? "GW-"+ruteObj.nama.slice(0,3).toUpperCase()+"-" : "GW-XXX-";
    const produkFlags = {};
    produkAktif.forEach(p => { produkFlags[`produk_${p.id}`] = (form.produkIds||[]).includes(p.id); });
    // ✅ FIX BUG "GAGAL disimpan — tidak ada izin" saat Tambah Toko:
    // input HTML <input type="number"> SELALU mengembalikan STRING lewat
    // e.target.value (walau type="number"), sedangkan Firebase Rules
    // mewajibkan field stok_<id> bertipe Number murni (newData.isNumber())
    // — kalau tidak, Firebase menolak SELURUH penulisan toko itu (muncul
    // sebagai "permission denied", padahal sebenarnya gagal validasi tipe
    // data, bukan soal role/izin). Sebelumnya field stok_<id> ikut
    // ke-spread apa adanya dari `form` (string) saat modal==="add" dan ada
    // produk yang dicentang + diisi stok awal — makanya baru ketahuan saat
    // bikin toko baru yang langsung diisi produk & stok sekaligus (biasa
    // terjadi saat setup rute/wilayah baru). Dipaksa jadi Number di sini,
    // sama seperti yang sudah benar dilakukan di TabKontrol.jsx.
    const stokFlags = {};
    if (modal === "add") {
      produkAktif.forEach(p => {
        if ((form.produkIds||[]).includes(p.id)) {
          stokFlags[`stok_${p.id}`] = Number(form[`stok_${p.id}`]) || 0;
        }
      });
    }
    if (modal==="add") {
      // ⚠️ FIX ID-COLLISION: dulu id toko = genId("T", db.toko) (nomor urut
      // dari data LOKAL). Karena addRecord menulis langsung ke path
      // toko/{id} (set, bukan push), dua perangkat yang menambah toko baru
      // hampir bersamaan saat offline bisa menghasilkan id yang SAMA —
      // toko yang satu KETIMPA toko lainnya tanpa peringatan saat sync.
      // id sekarang pakai genUniqueId() (timestamp+random, praktis mustahil
      // bentrok lintas-perangkat) — kode tampilan (mis. "GW-RTE-057") tetap
      // pakai nomor urut terpisah, sekarang diturunkan dari field `kode`
      // (bukan dari `id` lagi — lihat nextKodeCounter() di format.js untuk
      // kenapa itu penting).
      const counter = String(nextKodeCounter(db.toko)).padStart(3,"0");
      const newId = genUniqueId("T");
      const today = tglLokal();
      const tanggalMasuk = form.status === "Baru" ? (form.tanggalMasuk || today) : (form.tanggalMasuk || null);
      // ✅ Riwayat status: catat status awal toko sejak didaftarkan, supaya
      // Rekap Siklus Wilayah bisa tahu persis toko ini sudah "Aktif"/"Baru"
      // sejak tanggal berapa (bukan cuma status terkini).
      const statusHistory = appendStatusHistory([], form.status || "Aktif", tanggalMasuk || today, "Toko didaftarkan");
      addRecord("toko", { ...form, ...produkFlags, ...stokFlags, id:newId, kode:prefix+counter, tanggalMasuk, statusHistory, ...(createdBy ? { dibuatOleh: createdBy } : {}) });
      // ✅ Stok awal yang diketik punya CATATAN SENDIRI (entri penyesuaian
      // bertanda "stok-awal-toko"), supaya recalcTokoStok tidak menghapusnya
      // saat ada penyesuaian pertama sebelum toko pernah dikontrol.
      const stokAwalMap = {};
      produkAktif.forEach(p => { stokAwalMap[p.id] = stokFlags[`stok_${p.id}`]; });
      const entriStokAwal = buatEntriStokAwalToko({ tokoId:newId, tanggal: tanggalMasuk || today, stok: stokAwalMap, produkAktif, sales: butuhPersetujuan });
      if (entriStokAwal) addRecord("penyesuaian", entriStokAwal);
      // Foto toko baru → antrean foto (kompres, simpan lokal, upload saat online). Toko sudah tersimpan;
      // kalau foto gagal disiapkan, data toko tetap aman dan foto bisa ditambah lewat kolom "Foto".
      if (fotoTokoBaru && bisaUbahFoto && fotoAktif()) {
        tambahFotoTokoAntrean({ tokoId:newId, file:fotoTokoBaru })
          .catch(e => alert(`Toko tersimpan, tetapi foto gagal disiapkan: ${e?.message || e}\nTambahkan lewat kolom "Foto" di Master Toko.`));
      }
    } else {
      // Jika status diubah ke Baru dan belum ada tanggalMasuk, isi sekarang
      const existing = (db.toko||[]).find(t=>t.id===form.id);
      const tanggalMasuk = form.tanggalMasuk || (form.status === "Baru" && !existing?.tanggalMasuk
        ? tglLokal() : existing?.tanggalMasuk || null);
      // ✅ Kalau status BENAR-BENAR berubah lewat form edit ini, catat ke
      // riwayat status (tanggal = hari ini, karena form umum ini tidak
      // punya kolom tanggal khusus — untuk mengisi tanggal pasti yang bisa
      // digeser mundur, gunakan modal "🏷️ Edit Status Toko" di tab Kontrol).
      const today = tglLokal();
      const statusHistory = (form.status && existing && form.status !== existing.status)
        ? appendStatusHistory(existing.statusHistory, form.status, today, "Diubah lewat Master Toko")
        : (existing?.statusHistory || undefined);

      // ✅ SINKRONISASI: kalau Admin/Manajer melepas ceklis "Produk yang
      // Dijual" langsung dari sini (bukan lewat "Tarik Produk" di
      // Penyesuaian Stok/Kontrol), stok produk itu HARUS ikut dikosongkan —
      // dicatat sebagai entri "penyesuaian" (jenis Tarik) yang sudah
      // "disetujui" (Admin/Manajer, tidak perlu approval), bukan langsung
      // menimpa field stok_<id>. Kenapa lewat penyesuaian, bukan overwrite
      // langsung? Karena recalcTokoStok() menghitung ulang stok dari HISTORI
      // kontrol+penyesuaian (bukan dari nilai stok_<id> mentah) — kalau cuma
      // ditimpa langsung tanpa jejak, nilainya bisa "muncul lagi" diam-diam
      // begitu recalcTokoStok() terpicu ulang oleh aksi lain di toko ini
      // (sama seperti pola yang sudah diperbaiki di submitStok() di bawah).
      const produkDilepasIds = existing
        ? produkAktif.filter(p => !!existing[`produk_${p.id}`] && !(form.produkIds||[]).includes(p.id)).map(p=>p.id)
        : [];
      const turun = {};
      let adaTurun = false;
      produkDilepasIds.forEach(pid => {
        const sisaStok = Number(existing[`stok_${pid}`]||0);
        if (sisaStok > 0) { turun[`jumlah_${pid}`] = sisaStok; adaTurun = true; }
      });

      updateRecord("toko", form.id, { ...form, ...produkFlags, tanggalMasuk, ...(statusHistory ? { statusHistory } : {}) });

      if (adaTurun) {
        const catatan = `Produk dilepas dari ceklis "Produk yang Dijual" lewat Edit Toko (Master Toko) — stok ikut dikosongkan.`;
        const entriBaru = { id: genUniqueId("PZ"), tokoId: form.id, tanggal: today, jenis:"Tarik", catatan, dicatatOleh:"Admin/Manajer", status:"disetujui" };
        Object.assign(entriBaru, turun);
        addRecord("penyesuaian", entriBaru);
        recalcTokoStok(db, produkAktif, form.id, updateRecord, undefined, [...(db.penyesuaian||[]), entriBaru]);
      }
    }
    setFotoTokoBaru(null);
    setModal(null);
  }

  // Stok update modal
  function openStok(row) {
    const sf = {};
    produkAktif.forEach(p => { sf[p.id] = row[`stok_${p.id}`] || 0; });
    setStokForm({ tokoId:row.id, tokoNama:row.nama, stok:sf });
    setStokModal(true);
  }
  // ✅ SINKRONISASI (disamakan dengan Penyesuaian Stok / Tarik Toko di Tab
  // Kontrol): "Update Stok Awal" DULU langsung menimpa field stok_<id> di
  // Master Toko lewat updateRecord biasa. Ini punya 2 masalah:
  //  1. Tidak ada jejak audit sama sekali (beda dengan Penyesuaian Stok yang
  //     selalu tercatat di koleksi "penyesuaian"), dan nilainya bisa "hilang"
  //     tertimpa diam-diam saat recalcTokoStok() jalan lagi (dipicu entri
  //     Kontrol/Penyesuaian lain) — karena recalcTokoStok menghitung ulang
  //     stok dari histori kontrol+penyesuaian, BUKAN dari nilai stok_<id>
  //     yang ditimpa manual di sini.
  //  2. Tombolnya disembunyikan TOTAL untuk Sales (lihat kondisi render di
  //     bawah) — beda dengan Penyesuaian Stok & Tarik Toko yang sudah lama
  //     boleh diajukan Sales lewat alur menunggu → disetujui/otomatis 24 jam.
  // Sekarang disamakan: selisih (delta) stok lama vs baru dihitung, lalu
  // dicatat sebagai entri "penyesuaian" (jenis Tambah/Tarik) — persis pola
  // yang sama dipakai konfirmasiNonaktifkanToko() di TabKontrol.jsx. Kalau
  // yang mengajukan Sales, entri masuk status "menunggu" (otomatis disetujui
  // 24 jam kalau tidak ditinjau); kalau Admin/Manajer, langsung "disetujui".
  // Baik disetujui manual maupun otomatis, recalcTokoStok() yang akhirnya
  // menuliskan stok final ke Master Toko — sama seperti 2 fitur lain itu.
  function submitStok() {
    const t = (db.toko||[]).find(x => x.id === stokForm.tokoId);
    if (!t) { setStokModal(false); alert("Toko tidak ditemukan — mungkin sudah dihapus. Silakan tutup dan coba lagi."); return; }
    if (isSalesRestricted) {
      const ruteObj = (db.rute||[]).find(r=>r.id===t.ruteId);
      if (!bolehWilayah(ruteObj?.wilayahId)) {
        alert("Sebagai Sales, kamu hanya boleh mengoreksi stok toko di wilayahmu sendiri.");
        return;
      }
    }

    // ✅ Sinkron ceklis "Produk yang Dijual" (produkIds/produk_<id>) — sumber
    // kebenaran "sudah tercentang atau belum" dibaca dari flag produk_<id>
    // langsung (bukan array produkIds), sama seperti perbaikan sebelumnya di
    // fungsi ini, supaya toko lama yang produkIds-nya belum sinkron (mis.
    // hasil import) ikut terkoreksi otomatis, bukan malah tertimpa kosong.
    const existingIds = produkAktif.filter(p=>!!t[`produk_${p.id}`]).map(p=>p.id);
    const toAdd = [];
    const toRemove = [];
    const naik = {}, turun = {};
    let adaNaik = false, adaTurun = false;
    produkAktif.forEach(p => {
      const sebelum = Number(t[`stok_${p.id}`]||0);
      const sesudah = Number(stokForm.stok[p.id]||0);
      const delta = sesudah - sebelum;
      if (delta > 0) { naik[`jumlah_${p.id}`] = delta; adaNaik = true; }
      else if (delta < 0) { turun[`jumlah_${p.id}`] = -delta; adaTurun = true; }
      const sudahAda = !!t[`produk_${p.id}`];
      if (sesudah > 0 && !sudahAda) toAdd.push(p.id);
      else if (sesudah === 0 && sudahAda) toRemove.push(p.id);
    });

    // ✅ FIX: sebelumnya baris ini `return` diam-diam tanpa notifikasi apa pun
    // kalau tidak ada selisih stok — dari luar terlihat seperti tombol
    // "Simpan Stok" tidak melakukan apa-apa (tidak ada tanda berhasil MAUPUN
    // gagal). Sekarang selalu ada alert, supaya jelas: kalau memang tidak ada
    // angka yang berubah dari nilai sebelumnya, katakan itu secara eksplisit.
    if (!adaNaik && !adaTurun) {
      setStokModal(false);
      alert(`Tidak ada perubahan — angka stok yang diisi sama dengan stok toko "${t.nama}" saat ini.`);
      return;
    }

    const today = tglLokal();
    const status = butuhPersetujuan ? "menunggu" : "disetujui";
    const autoApproveAt = butuhPersetujuan ? (Date.now() + 24*60*60*1000) : null;
    const catatan = `Koreksi manual stok awal toko "${t.nama}" lewat Update Stok Awal (Tab Toko).`;
    const dicatatOleh = isSalesRestricted ? "Sales" : "Admin/Manajer";
    const entriesBaru = [];
    // Dipisah jadi 2 catatan (Tambah & Tarik) kalau campuran, biar arah
    // naik/turun per kelompok produk tetap benar — sama seperti pola di
    // konfirmasiNonaktifkanToko (TabKontrol.jsx).
    if (adaTurun) entriesBaru.push({ id: genUniqueId("PZ"), tokoId: t.id, tanggal: today, jenis:"Tarik", catatan, dicatatOleh, status, autoApproveAt, ...turun });
    if (adaNaik) entriesBaru.push({ id: genUniqueId("PZ"), tokoId: t.id, tanggal: today, jenis:"Tambah", catatan, dicatatOleh, status, autoApproveAt, ...naik });
    entriesBaru.forEach(e => addRecord("penyesuaian", e));

    // Ceklis "Produk yang Dijual" disinkron segera (sama seperti perilaku
    // Penyesuaian Stok yang sudah ada — ceklis tidak menunggu approval,
    // hanya ANGKA stok yang menunggu lewat recalcTokoStok di bawah).
    if (toAdd.length > 0 || toRemove.length > 0) {
      const finalIds = [...new Set(existingIds.filter(id=>!toRemove.includes(id)).concat(toAdd))];
      updateRecord("toko", t.id, { produkIds: finalIds, ...buildProdukFlagUpdates(produkAktif, finalIds) });
    }
    recalcTokoStok(db, produkAktif, t.id, updateRecord, undefined, [...(db.penyesuaian||[]), ...entriesBaru]);

    setStokModal(false);
    // ✅ FIX: dulu Admin/Manajer TIDAK dapat notifikasi apa pun setelah
    // "Simpan Stok" (cuma Sales yang dapat alert pengajuan) — sekarang
    // Admin/Manajer juga dapat konfirmasi eksplisit bahwa perubahan
    // tersimpan, supaya tidak ambigu dengan kasus "tidak ada perubahan" di atas.
    if (butuhPersetujuan) {
      alert(`Pengajuan koreksi stok toko "${t.nama}" terkirim. Menunggu persetujuan Admin/Manajer (otomatis disetujui dalam 24 jam kalau tidak ditinjau) — stok toko masih seperti semula sampai disetujui.`);
    } else {
      alert(`Stok toko "${t.nama}" berhasil diupdate.`);
    }
  }

  // Opsi Rute & Wilayah diurutkan per wilayah (abjad) lalu nama rute
  // (natural sort, angka di akhir nama diurutkan sebagai angka), agar mudah
  // dicari di dropdown pencarian.
  const ruteOpts = useMemo(() => {
    const list = (db.rute||[]).filter(r => bolehWilayah(r.wilayahId)).map(r => {
      const w = (db.wilayah||[]).find(x=>x.id===r.wilayahId);
      return { value:r.id, label:`${r.nama} (${w?.nama||"?"})`, wilayahNama:w?.nama||"", ruteNama:r.nama, wilayahId:r.wilayahId };
    });
    return list.sort((a,b) => {
      const wCompare = a.wilayahNama.localeCompare(b.wilayahNama, "id", { sensitivity:"base" });
      if (wCompare !== 0) return wCompare;
      return naturalCompare(a.ruteNama, b.ruteNama);
    });
  }, [db.rute, db.wilayah, bolehWilayah]);
  // Rute yang difilter sesuai wilayah yang dipilih di form (untuk dropdown form Tambah/Edit Toko)
  const ruteOptsFiltered = useMemo(() =>
    formWilayahId ? ruteOpts.filter(r => r.wilayahId === formWilayahId) : ruteOpts
  , [ruteOpts, formWilayahId]);
  // Rute yang difilter sesuai wilayah yang dipilih di FILTER PANEL (beda
  // dengan ruteOptsFiltered di atas yang khusus untuk form Tambah/Edit
  // Toko) — supaya dropdown Rute di filter cuma menampilkan rute dari
  // wilayah yang sedang difilter, bukan semua rute dari seluruh wilayah.
  const ruteOptsForFilter = useMemo(() =>
    filter.wilayahId ? ruteOpts.filter(r => r.wilayahId === filter.wilayahId) : ruteOpts
  , [ruteOpts, filter.wilayahId]);
  const wilayahOpts = useMemo(() => sortByNama(db.wilayah).filter(w => bolehWilayah(w.id)).map(w=>({ value:w.id, label:w.nama })), [db.wilayah, bolehWilayah]);

  // Import Toko dari Excel
  function importTokoFromRows(rows) {
    const errors = [];
    let skipped = 0;
    const existingToko = [...(db.toko||[])];
    const toAdd = [];          // toko baru yang aman langsung ditambahkan (tidak ada duplikat)
    const dupCandidates = [];  // { tokoObj, label } — nama toko duplikat dalam rute yang sama, menunggu keputusan user

    rows.forEach((row, i) => {
      const rowNum = i + 2; // header = baris 1
      const nama = String(row["Nama Toko*"] ?? row["Nama Toko"] ?? "").trim();
      const ruteNama = String(row["Rute*"] ?? row["Rute"] ?? "").trim();
      if (!nama || !ruteNama) { errors.push(`Baris ${rowNum}: Nama Toko & Rute wajib diisi`); skipped++; return; }
      const ruteObj = (db.rute||[]).find(r => r.nama.toLowerCase() === ruteNama.toLowerCase());
      if (!ruteObj) { errors.push(`Baris ${rowNum}: Rute "${ruteNama}" tidak ditemukan di Master Rute`); skipped++; return; }
      // Cek duplikat nama toko dalam rute yang sama (baik sudah ada di data
      // sebelumnya, maupun duplikat antar baris lain dalam file import ini).
      // TIDAK langsung dilewati — dikumpulkan dulu, lalu user ditanya apakah
      // tetap ingin menambahkannya atau melewatinya, supaya tidak ada nama
      // toko yang sama tanpa sengaja tercatat dua kali dalam satu rute.
      const isDup = existingToko.some(t => normTxt(t.nama) === normTxt(nama) && t.ruteId === ruteObj.id)
        || toAdd.some(t => normTxt(t.nama) === normTxt(nama) && t.ruteId === ruteObj.id)
        || dupCandidates.some(d => normTxt(d.tokoObj.nama) === normTxt(nama) && d.tokoObj.ruteId === ruteObj.id);
      let status = String(row["Status"] ?? "Aktif").trim();
      if (!["Aktif","Non-Aktif","Baru"].includes(status)) status = "Aktif";
      const catatan = String(row["Catatan"] ?? "").trim();
      const produkFlags = {};
      produkAktif.forEach(p => {
        const v = String(row[`Jual: ${p.nama}`] ?? "").trim().toLowerCase();
        produkFlags[`produk_${p.id}`] = ["ya","yes","true","1"].includes(v);
      });
      // ✅ FIX SINKRONISASI: sebelumnya import toko hanya mengisi flag
      // produk_<id>, TIDAK PERNAH mengisi array produkIds sama sekali —
      // padahal beberapa fitur lain (Update Stok Awal sebelum diperbaiki,
      // Penyesuaian Stok, badge "produk baru") membaca produkIds sebagai
      // acuan. Toko hasil import jadi punya dua representasi yang tidak
      // sinkron sejak awal dibuat. Disamakan di sini: produkIds diturunkan
      // dari flag yang sama persis.
      const produkIdsFromImport = produkAktif.filter(p=>produkFlags[`produk_${p.id}`]).map(p=>p.id);
      // ⚠️ FIX ID-COLLISION (sama seperti submitForm di atas): id asli
      // pakai genUniqueId(), nomor urut cuma dipakai untuk kode tampilan —
      // dan sekarang diturunkan dari field `kode` (bukan `id`), lihat
      // nextKodeCounter() di format.js. Ini titik yang PALING kena dampak
      // bug lama: import sekali jalan bisa menambah puluhan toko dengan
      // Date.now() yang nyaris sama, jadi kode yang diturunkan dari `id`
      // (basis-36) gampang tabrakan MASSAL dalam satu batch — persis kasus
      // yang dilaporkan (banyak toko beda kebagian kode identik).
      const seqForKode = nextKodeCounter([...existingToko, ...toAdd, ...dupCandidates.map(d=>d.tokoObj)]);
      const newId = genUniqueId("T");
      const prefix = "GW-"+ruteObj.nama.slice(0,3).toUpperCase()+"-";
      const counter = String(seqForKode).padStart(3,"0");
      const today = tglLokal();
      const tanggalMasukImport = status === "Baru" ? today : null;
      // Baca stok produk dari kolom Excel jika ada (Stok: <nama produk>)
      const stokFromExcel = {};
      produkAktif.forEach(p => {
        const stokVal = Number(row[`Stok: ${p.nama}`] ?? row[`Stok ${p.nama}`] ?? 0);
        stokFromExcel[`stok_${p.id}`] = isNaN(stokVal) ? 0 : stokVal;
      });
      const tokoObj = { id:newId, nama, ruteId:ruteObj.id, status, catatan, kode:prefix+counter, tanggalMasuk:tanggalMasukImport, produkIds: produkIdsFromImport, ...produkFlags, ...stokFromExcel };
      if (isDup) {
        dupCandidates.push({ tokoObj, label: `Toko "${nama}" di rute "${ruteObj.nama}" (baris ${rowNum})` });
      } else {
        toAdd.push(tokoObj);
      }
    });

    // Komit final: dipanggil langsung kalau tidak ada duplikat sama sekali,
    // atau dipanggil setelah user memilih di dialog konfirmasi duplikat.
    function commit(includeDuplicates) {
      const finalNew = includeDuplicates ? [...toAdd, ...dupCandidates.map(d=>d.tokoObj)] : toAdd;
      const skippedDup = includeDuplicates ? 0 : dupCandidates.length;
      // ✅ FIX RISIKO IMPORT DI SKALA BESAR: sebelumnya baris ini memakai
      // save({ ...db, toko:[...existingToko, ...finalNew] }) — yang menulis
      // ULANG SELURUH koleksi toko (ribuan record lama + yang baru) sebagai
      // SATU set() raksasa ke Firebase (bukan cuma record yang baru
      // diimpor). Di skala 4000+ toko ini: (1) boros bandwidth — upload
      // ulang semua data yang sebenarnya tidak berubah; (2) kalau field
      // APAPUN di toko MANAPUN (bukan cuma yang baru diimpor) kebetulan
      // tidak lolos .validate Firebase, SELURUH proses import ikut gagal
      // tanpa ada petunjuk baris mana penyebabnya; (3) rawan menimpa
      // perubahan toko lain yang baru saja disimpan device/pengguna lain,
      // karena snapshot lokal `existingToko` yang dipakai bisa saja sudah
      // sedikit basi (stale) dibanding data terbaru di server saat commit
      // ini benar-benar terkirim. Sekarang setiap toko baru ditulis SATU
      // PER SATU lewat addRecord (path kecil `toko/<id>` masing-masing),
      // persis sama seperti alur Tambah Toko manual — jauh lebih hemat &
      // aman, dan kalau ada satu baris gagal, baris lain tetap tersimpan.
      finalNew.forEach(t => {
        addRecord("toko", t);
        // Stok awal dari kolom Excel juga dicatat (lihat submitForm / buatEntriStokAwalToko).
        const stokMap = {};
        produkAktif.forEach(p => { stokMap[p.id] = t[`stok_${p.id}`]; });
        const e = buatEntriStokAwalToko({ tokoId:t.id, tanggal: t.tanggalMasuk || tglLokal(), stok: stokMap, produkAktif, sales: butuhPersetujuan });
        if (e) addRecord("penyesuaian", e);
      });
      return { added: finalNew.length, skipped: skipped + skippedDup, errors };
    }

    if (dupCandidates.length > 0) {
      return {
        needsConfirm: true,
        title: <><Icon.warning size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Toko Duplikat Ditemukan</>,
        message: `Ditemukan ${dupCandidates.length} toko dengan nama yang sama pada rute yang sama:`,
        dupList: dupCandidates.map(d => d.label),
        onConfirm: commit, // onConfirm(true) = tetap tambahkan semua, onConfirm(false) = lewati yang duplikat
      };
    }
    return commit(false);
  }

  const cols = [
    { key:"kode",       label:"Kode",    render:v=><code style={{ fontSize:11, color:T.blue }}>{v}</code> },
    { key:"nama",       label:"Nama Toko", render:v=><b>{v}</b> },
    { key:"ruteNama",   label:"Rute",    render:v=><Badge color={T.teal}>{v}</Badge> },
    { key:"wilayahNama",label:"Wilayah" },
    { key:"status",     label:"Status",  render:v=><Badge color={v==="Aktif"?T.green:v==="Baru"?T.blue:T.red}>{v}</Badge> },
    { key:"id", label:"Riwayat Kontrol", render:(v)=>{
        const m = masalahByToko.get(v);
        return m
          ? <span title={`Tercatat Bermasalah ${m.n}× pada kontrol${m.terakhir ? " — terakhir " + m.terakhir : ""}`}>
              <Badge color={CATATAN_STATUS.masalah.color}>Pernah Bermasalah · {m.n}×</Badge>
            </span>
          : <span style={{ color:T.gray400 }}>—</span>;
      } },
    { key:"tanggalMasuk", label:"Tgl Masuk", render:(v,row)=> row.status==="Baru" && v
      ? <span style={{ fontSize:11, color:T.blue }}>{v}</span>
      : <span style={{ color:T.gray400 }}>—</span> },
    ...(fotoAktif() ? [{ key:"fotoToko", label:"Foto", render:(v,row)=>(
      <button type="button" onClick={()=>setFotoModalId(row.id)}
        style={{ border:"none", background:"none", cursor:"pointer", padding:0, fontSize:12, color: v ? T.green : T.gray400 }}
        title={v ? "Lihat / ganti foto toko" : (bisaUbahFoto ? "Tambah foto toko" : "Belum ada foto")}>
        {v ? <span style={{ display:"inline-flex", alignItems:"center", gap:4 }}><Icon.camera size={14} strokeWidth={2} />Ada</span> : (bisaUbahFoto ? <span style={{ display:"inline-flex", alignItems:"center", gap:4 }}><Icon.add size={13} strokeWidth={2.2} />Foto</span> : "—")}
      </button>) }] : []),
    ...produkAktif.map(p=>({ key:`produk_${p.id}`, label:p.nama, render:v=><span>{v?<Icon.checkCircle size={14} strokeWidth={2} color={T.green}/>:"—"}</span> })),
  ];

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16, flexWrap:"wrap", gap:12 }}>
        <div>
          <div style={{ fontSize:18, fontWeight:700, color:T.gray800, display:"flex", alignItems:"center", gap:7 }}><Icon.toko size={19} strokeWidth={2} /> Master Toko</div>
          <div style={{ fontSize:12, color:T.gray400 }}>{sorted.length} toko · {sorted.filter(t=>t.status==="Aktif").length} aktif · terurut abjad</div>
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          {!isSalesRestricted && <ImportMenu label="Import Toko" onTemplate={()=>downloadTokoTemplate(db)} onParseRows={importTokoFromRows} />}
          <ExportMenu data={data} columns={cols} title="Data Toko" filename="toko" />
          {!isSalesRestricted && <Btn variant="secondary" onClick={scanDuplicateKode} icon={Icon.refresh} title="Alat sekali-pakai: cari & perbaiki toko yang kebagian kode tampilan yang sama (bug lama, sudah diperbaiki untuk data baru)">Perbaiki Kode Duplikat</Btn>}
          {!isSalesRestricted && <Btn variant="secondary" icon={Icon.warning} onClick={() => setLaporanStok(periksaSelisihStok(db, produkAktif))}>Cek Selisih Stok</Btn>}
          {!isSalesRestricted && <Btn variant="secondary" onClick={auditStokAwal} icon={Icon.refresh} title="Alat sekali-pakai: catat stok awal toko lama yang belum punya catatan, dan tampilkan toko yang stoknya perlu ditinjau">Audit Stok Awal</Btn>}
          {bisaTambahToko && <Btn onClick={openAdd} icon={Icon.add}>Tambah Toko</Btn>}
        </div>
      </div>
      {isSalesRestricted && (
        <div style={{ background:T.greenLt, border:`1px solid ${T.greenMid}44`, borderRadius:10,
          padding:"8px 14px", fontSize:12, color:T.green, marginBottom:12 }}>
          <Icon.lock size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> {salesWilayahIds.length ? <>Menampilkan toko di wilayah kamu saja (<b>{namaWilayah(salesWilayahIds, db.wilayah)}</b>).</> : <>Akunmu belum diberi wilayah tugas — hubungi Admin.</>} Kamu bisa {[bolehUbahNamaToko && "mengubah nama toko", bolehPindahRuteToko && "memindah toko ke rute lain di wilayahmu", bolehTambahToko && "menambah toko baru di wilayahmu", bisaUbahFoto && "mengelola foto toko"].filter(Boolean).join(", ") || "melihat data toko"}; perubahan
          status/produk perlu Admin atau Manajer, dan koreksi stok lewat pengajuan.
        </div>
      )}
      <FilterBar filters={[
        { key:"q",        label:"Cari Nama Toko / Kode", value:filter.q, placeholder:"Ketik untuk mencari..." },
        { key:"wilayahId",label:"Wilayah",          value:filter.wilayahId, options:wilayahOpts },
        { key:"ruteId",   label:"Rute",             value:filter.ruteId,    options:ruteOptsForFilter },
        { key:"status",   label:"Status",           value:filter.status,    options:[{value:"Aktif",label:"Aktif"},{value:"Baru",label:"Baru"},{value:"Non-Aktif",label:"Non-Aktif"}] },
        { key:"produkId", label:"Produk Dititip",   value:filter.produkId,  options:produkOptsForFilter },
        { key:"riwayat",  label:"Riwayat Kontrol",  value:filter.riwayat||"", options:[{value:"bermasalah",label:"Pernah Bermasalah"},{value:"aman",label:"Tidak Pernah Bermasalah"}] },
      ]} onChange={(k,v)=>setFilter(p=>{
        const next = {...p,[k]:v};
        // Reset rute yang dipilih kalau wilayah diganti, supaya tidak
        // "nyangkut" filter rute dari wilayah sebelumnya.
        if (k==="wilayahId") next.ruteId = "";
        return next;
      })} onReset={()=>setFilter({q:"",ruteId:"",wilayahId:"",status:"",produkId:"",riwayat:""})} />
      <BulkActionBar
        selectedIds={selectedIds} total={data.length}
        onSelectAll={()=>toggleSelectAll(data, false)}
        onClearAll={()=>setSelectedIds([])}
        onDeleteSelected={deleteSelected} label="toko"
        extraActions={!isSalesRestricted && (
          <Btn variant="secondary" size="sm" icon={Icon.shuffle} onClick={openPindahRuteMassal}>
            Pindah Rute {selectedIds.length} Toko
          </Btn>
        )} />
      <Card padding={0}>
        {/* ✅ FIX SINKRONISASI/HAK AKSES: sebelumnya onEdit di sini TIDAK
            dibatasi sama sekali (beda dengan onDelete di bawah yang sudah
            benar dikunci untuk Sales) — padahal form edit toko ini bisa
            mengubah field struktural: Rute (dropdown-nya menampilkan SEMUA
            rute dari SEMUA wilayah, tanpa filter wilayah Sales — jadi Sales
            bisa memindahkan toko keluar dari wilayahnya sendiri), Status
            (melewati alur "Nonaktifkan Toko" yang benar, yang otomatis
            mencatat penarikan stok sebagai Penyesuaian beraudit), dan ceklis
            "Produk yang Dijual" (melewati alur approval Penyesuaian Stok
            sepenuhnya). Dikunci sama seperti onDelete. */}
        <Table columns={cols} data={data} onEdit={isSalesRestricted ? (bisaEditSales ? openUbahSales : undefined) : openEdit}
          onDelete={isSalesRestricted ? undefined : (id=>{ if(confirm("Hapus toko ini?")) deleteRecord("toko",id); })}
          selectedIds={selectedIds}
          onToggleSelect={isSalesRestricted ? undefined : toggleSelect} onToggleSelectAll={isSalesRestricted ? undefined : toggleSelectAll} />
      </Card>
      {/* Panel Daftar Stok Produk per Toko dengan Filter */}
      <div style={{ marginTop:16 }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
          marginBottom: showStokPanel ? 12 : 0 }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ fontSize:14, fontWeight:700, color:T.gray800, display:"flex", alignItems:"center", gap:6 }}><Icon.package size={16} strokeWidth={2} /> Daftar Stok Produk per Toko</div>
            <Badge color={T.teal}>{data.length} toko</Badge>
          </div>
          <Btn variant="secondary" size="sm"
            onClick={()=>setShowStokPanel(v=>!v)}>
            {showStokPanel ? "▲ Sembunyikan" : "▼ Tampilkan"}
          </Btn>
        </div>
        {showStokPanel && (() => {
          // Filter stok panel
          const stokData = data.filter(t =>
            (!stokFilter.q || t.nama.toLowerCase().includes(stokFilter.q.toLowerCase()) || t.kode?.toLowerCase().includes(stokFilter.q.toLowerCase())) &&
            (!stokFilter.ruteId || t.ruteId === stokFilter.ruteId) &&
            (!stokFilter.wilayahId || t.wilayahId === stokFilter.wilayahId)
          ).filter(t =>
            // Filter by produk stok: hanya tampilkan toko yang punya stok > 0 untuk produk terpilih
            !stokFilter.produkId || (t[`stok_${stokFilter.produkId}`]||0) > 0
          );

          return (
            <div>
              {/* Filter Bar Stok */}
              <div style={{ display:"flex", gap:10, flexWrap:"wrap", alignItems:"flex-end",
                background:T.white, border:`1px solid ${T.gray200}`, borderRadius:12, padding:"12px 16px", marginBottom:12 }}>
                <div style={{ minWidth:180, flex:1 }}>
                  <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4, display:"flex", alignItems:"center", gap:4 }}><Icon.search size={12} strokeWidth={2} /> Cari Toko</div>
                  <InputTeks value={stokFilter.q} onCommit={v=>setStokFilter(p=>({...p,q:v}))}
                    placeholder="Nama toko / kode..."
                    style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                      borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white, boxSizing:"border-box" }} />
                </div>
                <div style={{ minWidth:140, flex:1 }}>
                  <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Wilayah</div>
                  <select value={stokFilter.wilayahId}
                    onChange={e=>setStokFilter(p=>({...p, wilayahId:e.target.value, ruteId:""}))}
                    style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                      borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
                    <option value="">Semua</option>
                    {wilayahOpts.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div style={{ minWidth:140, flex:1 }}>
                  <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Rute</div>
                  <select value={stokFilter.ruteId}
                    onChange={e=>setStokFilter(p=>({...p, ruteId:e.target.value}))}
                    style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                      borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
                    <option value="">Semua</option>
                    {(stokFilter.wilayahId
                      ? ruteOpts.filter(r => {
                          const rObj = (db.rute||[]).find(x=>x.id===r.value);
                          return rObj?.wilayahId === stokFilter.wilayahId;
                        })
                      : ruteOpts
                    ).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div style={{ minWidth:160, flex:1 }}>
                  <div style={{ fontSize:11, fontWeight:600, color:T.gray600, marginBottom:4 }}>Filter Produk (stok &gt; 0)</div>
                  <select value={stokFilter.produkId}
                    onChange={e=>setStokFilter(p=>({...p, produkId:e.target.value}))}
                    style={{ width:"100%", padding:"7px 10px", border:`1.5px solid ${T.gray200}`,
                      borderRadius:10, fontSize:12, fontFamily:"inherit", background:T.white }}>
                    <option value="">Semua produk</option>
                    {produkAktif.map(p=><option key={p.id} value={p.id}>{p.nama}</option>)}
                  </select>
                </div>
                <Btn variant="secondary" size="sm"
                  onClick={()=>setStokFilter({q:"",ruteId:"",wilayahId:"",produkId:""})}>
                  Reset
                </Btn>
              </div>

              {stokData.length === 0 ? (
                <div style={{ textAlign:"center", color:T.gray400, padding:24, fontSize:13 }}>
                  Tidak ada toko dengan stok yang sesuai filter.
                </div>
              ) : (
                <div style={{ overflowX:"auto" }}>
                  <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                    <thead>
                      <tr style={{ background:T.gray50, borderBottom:`2px solid ${T.gray200}` }}>
                        <th style={{ padding:"8px 12px", textAlign:"left", fontWeight:700, color:T.gray600, fontSize:11, textTransform:"uppercase" }}>Toko</th>
                        <th style={{ padding:"8px 12px", textAlign:"left", fontWeight:700, color:T.gray600, fontSize:11, textTransform:"uppercase" }}>Rute</th>
                        {produkAktif.map(p=>(
                          <th key={p.id} style={{ padding:"8px 12px", textAlign:"center", fontWeight:700,
                            color: stokFilter.produkId === p.id ? T.green : T.gray600,
                            fontSize:11, textTransform:"uppercase" }}>
                            <Icon.package size={11} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:3}} />{p.nama}
                          </th>
                        ))}
                        <th style={{ padding:"8px 12px", textAlign:"right", fontWeight:700, color:T.gray600, fontSize:11 }}>AKSI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stokData.map((t,i) => (
                        <tr key={t.id} style={{ background:i%2===0?T.white:T.gray50, borderBottom:`1px solid ${T.gray100}` }}>
                          <td style={{ padding:"8px 12px", fontWeight:700 }}>
                            {t.nama}
                            {t.status === "Baru" && <span style={{ marginLeft:6, fontSize:9, background:T.blue, color:"#fff", borderRadius:99, padding:"1px 6px" }}>BARU</span>}
                          </td>
                          <td style={{ padding:"8px 12px", color:T.teal }}>{t.ruteNama}</td>
                          {produkAktif.map(p=>{
                            const stok = t[`stok_${p.id}`]||0;
                            return (
                              <td key={p.id} style={{ padding:"8px 12px", textAlign:"center",
                                fontWeight: stok > 0 ? 700 : 400,
                                color: stok > 0 ? T.green : T.gray400,
                                background: stokFilter.produkId === p.id ? (stok > 0 ? T.greenLt : T.redLt) : "transparent" }}>
                                {stok > 0 ? <span style={{display:"inline-flex",alignItems:"center",gap:3}}><Icon.checkCircle size={12} strokeWidth={2}/>{fmt(stok)}</span> : "—"}
                              </td>
                            );
                          })}
                          <td style={{ padding:"8px 12px", textAlign:"right" }}>
                            <Btn variant="secondary" size="sm" icon={Icon.edit} onClick={()=>openStok(t)}>
                              {butuhPersetujuan ? "Ajukan Koreksi" : "Update"}
                            </Btn>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ fontSize:11, color:T.gray400, marginTop:8, textAlign:"right" }}>
                    Menampilkan {stokData.length} dari {data.length} toko
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {modal && (
        <Modal title={modal==="add"?"Tambah Toko":"Edit Toko"} onClose={()=>setModal(null)}>
          {isSalesRestricted && (
            <div style={{ background:T.greenLt, border:`1px solid ${T.greenMid}44`, borderRadius:10,
              padding:"8px 12px", fontSize:12, color:T.green, marginBottom:12 }}>
              <Icon.lock size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> {modal==="add"
                ? <>Toko baru hanya bisa ditambahkan ke <b>rute di wilayah tugasmu</b>, dengan status Aktif atau Baru. Mengubah toko yang sudah ada perlu izin lain atau Admin/Manajer.</>
                : <>Sebagai Sales, kamu cuma bisa memperbaiki <b>Nama Toko</b> dan <b>Rute</b>. Perubahan lain (status, produk, stok) perlu dilakukan Admin/Manajer.</>}
            </div>
          )}
          <Input label="Nama Toko" value={form.nama} onChange={v=>f("nama",v)} required placeholder="cth: Toko Barokah" />
          {!isSalesRestricted && (
            <SearchableSelect label="Filter Wilayah (opsional)" value={formWilayahId}
              onChange={v=>{ setFormWilayahId(v); f("ruteId",""); }}
              options={wilayahOpts} placeholder="Pilih wilayah untuk filter rute..." />
          )}
          <SearchableSelect label="Rute" value={form.ruteId} onChange={v=>f("ruteId",v)} options={isSalesRestricted ? ruteOpts : ruteOptsFiltered} required placeholder={isSalesRestricted ? "Pilih rute di wilayahmu..." : (formWilayahId ? "Pilih rute..." : "Cari rute / wilayah...")} />
          {modal==="add" && <FotoTokoBaruInput file={fotoTokoBaru} setFile={setFotoTokoBaru} bisaUbah={bisaUbahFoto} />}
          {(!isSalesRestricted || modal==="add") && (
            <>
              <Input label="Status" value={form.status} onChange={v=>f("status",v)}
                options={isSalesRestricted
                  ? [{value:"Aktif",label:"Aktif"},{value:"Baru",label:"Baru (trial)"}]
                  : [{value:"Aktif",label:"Aktif"},{value:"Non-Aktif",label:"Non-Aktif"},{value:"Baru",label:"Baru (trial)"}]} />
              {form.status === "Baru" && (
                <Input label="Tanggal Masuk (Baru)" value={form.tanggalMasuk||tglLokal()}
                  onChange={v=>f("tanggalMasuk",v)} type="date"
                  hint="Dipakai untuk auto-upgrade ke Aktif setelah 30 hari" />
              )}
              <div style={{ marginBottom:14 }}>
                <div style={{ fontSize:12, fontWeight:600, color:T.gray600, marginBottom:8 }}>
                  Produk yang Dijual{modal==="add" ? " & Stok Awal" : ""}:
                </div>
                <div className="gw-grid2" style={{ display:"grid", gridTemplateColumns: modal==="add" ? "1fr" : "1fr 1fr", gap:6 }}>
                  {produkAktif.map(p => {
                    const checked = (form.produkIds||[]).includes(p.id);
                    return (
                    <div key={p.id} style={{ display:"flex", alignItems:"center", gap:8, padding:"8px 12px",
                      border:`1.5px solid ${checked?T.green:T.gray200}`,
                      borderRadius:10, background:checked?T.greenLt:T.white }}>
                      <label style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer", flex:1 }}>
                        <input type="checkbox" checked={checked}
                          onChange={e => {
                            const ids = form.produkIds||[];
                            f("produkIds", e.target.checked ? [...ids,p.id] : ids.filter(x=>x!==p.id));
                            if (modal==="add" && !e.target.checked) f(`stok_${p.id}`, 0);
                          }}
                          style={{ accentColor:T.green }} />
                        <span style={{ fontSize:13, fontWeight:600 }}>{p.nama}</span>
                        <span style={{ fontSize:11, color:T.gray400 }}>{fmtRp(p.harga)}</span>
                      </label>
                      {modal==="add" && checked && (
                        <input type="number" min="0" placeholder="Stok awal"
                          value={form[`stok_${p.id}`]||""}
                          onChange={e=>f(`stok_${p.id}`, e.target.value)}
                          style={{ width:90, padding:"6px 8px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:13, fontFamily:"inherit" }} />
                      )}
                    </div>
                    );
                  })}
                </div>
              </div>
              <Input label="Catatan" value={form.catatan||""} onChange={v=>f("catatan",v)} type="textarea" />
            </>
          )}
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Batal</Btn>
            <Btn onClick={submit}>{modal==="add"?"Simpan":"Update"}</Btn>
          </div>
        </Modal>
      )}

      {laporanStok && !isSalesRestricted && (
        <Modal title="Cek Selisih Stok" onClose={()=>setLaporanStok(null)}>
          <div style={{ fontSize:13, lineHeight:1.6, maxHeight:"60vh", overflowY:"auto" }}>
            <p>Pastikan sinkron sudah selesai dan semua HP Sales sudah mengirim datanya. Laporan ini tidak mengubah apa pun.</p>
            <p><b>{laporanStok.selisih.length}</b> toko berbeda, <b>{laporanStok.dilewati.length}</b> tidak bisa dicek (muat tahun lama dulu), <b>{laporanStok.tanpaRiwayat.length}</b> punya stok tanpa riwayat (tidak bisa diverifikasi).</p>
            {laporanStok.selisih.map(({ toko, beda }) => (
              <div key={toko.id} style={{ borderTop:"1px solid #E5E7EB", padding:"8px 0" }}>
                <b>{toko.nama}</b> ({toko.kode || toko.id})
                {beda.map(b => <div key={b.produk}>{b.produk}: tercatat {b.tercatat}, seharusnya {b.seharusnya}</div>)}
              </div>
            ))}
            {laporanStok.tanpaRiwayat.length > 0 && (
              <div style={{ borderTop:"1px solid #E5E7EB", padding:"8px 0" }}>
                Tanpa riwayat: {laporanStok.tanpaRiwayat.map(t => t.nama).join(", ")}
              </div>
            )}
          </div>
        </Modal>
      )}

      {stokModal && (
        <Modal title={<><Icon.package size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Update Stok Awal — {stokForm.tokoNama}</>} onClose={()=>setStokModal(false)}>
          <div style={{ fontSize:13, color:T.gray600, marginBottom:16 }}>
            Stok ini otomatis ter-update setiap kali ada entri <b>Kontrol Bulanan</b> baru untuk toko ini
            — nilai "Stok Awal" pada kontrol terakhir dibawa apa adanya (sudah termasuk hasil
            restock etalase saat kunjungan itu). Gunakan form ini hanya untuk <b>koreksi manual</b>
            (misal: stok opname, retur, atau setup awal sebelum ada kontrol).
          </div>
          {butuhPersetujuan && (
            <div style={{ background:T.greenLt, border:`1px solid ${T.greenMid}44`, borderRadius:10,
              padding:"8px 12px", fontSize:12, color:T.green, marginBottom:16 }}>
              <Icon.lock size={13} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> Sebagai Sales, koreksi ini akan
              tercatat sebagai <b>pengajuan Penyesuaian Stok</b> berstatus menunggu — stok toko baru berubah
              setelah disetujui Admin/Manajer (atau otomatis disetujui dalam 24 jam kalau tidak ditinjau).
            </div>
          )}
          {produkAktif.map(p => (
            <Input key={p.id} label={`Stok ${p.nama} (${p.id})`}
              value={nilaiInput(stokForm.stok?.[p.id])} placeholder="-"
              onChange={v => setStokForm(sf=>({ ...sf, stok:{ ...sf.stok, [p.id]:v } }))}
              type="number" />
          ))}
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>setStokModal(false)}>Batal</Btn>
            <Btn onClick={submitStok}>Simpan Stok</Btn>
          </div>
        </Modal>
      )}

      {fixKodeModal && (
        <Modal title={<><Icon.refresh size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Perbaiki Kode Duplikat — {fixKodeModal.fixList.length} Toko</>} onClose={()=>setFixKodeModal(null)}>
          <div style={{ fontSize:13, color:T.gray600, marginBottom:14 }}>
            Ditemukan <b>{fixKodeModal.totalGrup}</b> kode yang dipakai lebih dari satu toko (bug lama
            saat pembuatan kode — sudah diperbaiki untuk toko baru). Untuk tiap kode yang bentrok, toko
            yang paling <b>duluan didaftarkan</b> kodenya dibiarkan seperti semula; toko lain di grup yang
            sama akan diberi kode baru yang unik seperti daftar di bawah:
          </div>
          <div style={{ maxHeight:320, overflowY:"auto", border:`1px solid ${T.gray200}`, borderRadius:10 }}>
            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12.5 }}>
              <thead><tr style={{ background:T.gray50, textAlign:"left" }}>
                <th style={{ padding:"7px 10px" }}>Toko</th>
                <th style={{ padding:"7px 10px" }}>Rute</th>
                <th style={{ padding:"7px 10px" }}>Kode Lama</th>
                <th style={{ padding:"7px 10px" }}>Kode Baru</th>
              </tr></thead>
              <tbody>
                {fixKodeModal.fixList.map(f => (
                  <tr key={f.id} style={{ borderTop:`1px solid ${T.gray100}` }}>
                    <td style={{ padding:"7px 10px" }}>{f.nama}</td>
                    <td style={{ padding:"7px 10px" }}>{f.ruteNama}</td>
                    <td style={{ padding:"7px 10px", color:T.gray400 }}>{f.kodeLama}</td>
                    <td style={{ padding:"7px 10px", color:T.green, fontWeight:700 }}>{f.kodeBaru}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:14 }}>
            <Btn variant="secondary" onClick={()=>setFixKodeModal(null)}>Batal</Btn>
            <Btn onClick={terapkanFixKode}>Terapkan {fixKodeModal.fixList.length} Perbaikan</Btn>
          </div>
        </Modal>
      )}

      {pindahRuteModal && (
        <Modal title={<><Icon.shuffle size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Pindah Rute Massal — {selectedIds.length} Toko Terpilih</>} onClose={()=>setPindahRuteModal(false)}>
          <div style={{ fontSize:13, color:T.gray600, marginBottom:16 }}>
            Semua toko yang dicentang akan dipindahkan ke rute tujuan yang dipilih di bawah ini.
            Berguna untuk migrasi banyak toko sekaligus (mis. rute dipecah/digabung, atau
            toko-toko dialihkan ke sales/rute baru).
          </div>
          <SearchableSelect label="Filter Wilayah (opsional)" value={pindahRuteWilayahId}
            onChange={v=>{ setPindahRuteWilayahId(v); setPindahRuteTarget(""); }}
            options={wilayahOpts} placeholder="Pilih wilayah untuk mempersempit daftar rute..." />
          <SearchableSelect label="Rute Tujuan" value={pindahRuteTarget}
            onChange={setPindahRuteTarget}
            options={pindahRuteWilayahId ? ruteOpts.filter(r=>r.wilayahId===pindahRuteWilayahId) : ruteOpts}
            required placeholder="Cari rute / wilayah..." />
          <div style={{ background:T.gray50, borderRadius:10, padding:"10px 14px", marginTop:4, marginBottom:8, fontSize:12, color:T.gray600 }}>
            Toko terpilih: <b>{selectedIds.length}</b>
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>setPindahRuteModal(false)}>Batal</Btn>
            <Btn onClick={submitPindahRuteMassal}>Pindahkan {selectedIds.length} Toko</Btn>
          </div>
        </Modal>
      )}
      {salesModal && (
        <Modal title="Ubah Data Toko" onClose={()=>setSalesModal(null)} width={440}>
          {bolehUbahNamaToko
            ? <Input label="Nama Toko" value={salesModal.namaBaru} required
                onChange={v=>setSalesModal(m=>({ ...m, namaBaru: v }))} placeholder="cth: Toko Barokah" />
            : <div style={{ fontSize:13, marginBottom:12 }}><b>{salesModal.nama}</b></div>}
          {bolehPindahRuteToko && (
            <SearchableSelect label="Rute" value={salesModal.ruteBaru}
              onChange={v=>setSalesModal(m=>({ ...m, ruteBaru: v }))}
              options={ruteOpts} placeholder="Pilih rute di wilayahmu..." />
          )}
          <div style={{ fontSize:11.5, color:T.gray600, marginBottom:12 }}>
            Hanya {[bolehUbahNamaToko && "nama", bolehPindahRuteToko && "rute (di wilayah kerjamu)"].filter(Boolean).join(" dan ")} yang berubah.
            Kode, status, produk, dan stok toko tetap.
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
            <Btn variant="secondary" onClick={()=>setSalesModal(null)}>Batal</Btn>
            <Btn onClick={submitUbahSales}>Simpan</Btn>
          </div>
        </Modal>
      )}

      {fotoModalId && (
        <FotoTokoModal toko={(db.toko||[]).find(t=>t.id===fotoModalId) || { id:fotoModalId, nama:"" }}
          bisaUbah={bisaUbahFoto} updateRecord={updateRecord} onClose={()=>setFotoModalId(null)} />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
//  TAB PRODUK (tipe isi manual)
// ─────────────────────────────────────────────

// ✅ PERFORMA: lihat komentar di Dashboard.jsx untuk alasan React.memo di sini.
export const TabToko = React.memo(TabTokoImpl);
