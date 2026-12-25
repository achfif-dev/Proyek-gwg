import { pengaturanLokasi } from "../../lib/lokasi";
import { pengaturanFoto } from "../../lib/wajibFoto";
import { UKURAN_TAMPILAN, pengaturanTampilan, ukuranTampilan } from "../../lib/tampilan";
import React, { useState } from "react";
import { Badge, Btn, Card, ExportMenu, Input, Modal, Table } from "../../components/ui";
import { SUPER_ADMIN_CANONICAL_ID, SUPER_ADMIN_EMAIL, isSuperAdminEmail } from "../../config/superAdmin";
import { tampilkanDaftar } from "../../lib/sembunyikanSuperAdmin";
import { Dashboard } from "../../features/dashboard/Dashboard";
import { encodeEmailKey } from "../../lib/dataHelpers";
import { fieldWilayah, namaWilayah, wilayahPengguna } from "../../lib/wilayahAkses";
import { teksDiam } from "../../lib/presenceHelpers";
import { T } from "../../theme/tokens";
import { Icon } from "../../theme/icons.jsx";
import { pengaturanAkuntansi, tanggalMulaiAkuntansi } from "../../lib/akuntansiAktif";
import { tglLokal } from "../../lib/format";

function TabPenggunaImpl({ db, addRecord, updateRecord, deleteRecord, isEmergencyAdmin, listDeletedUsers, restoreDeletedUser, activeUsers, pindahIdPengguna, viewerIsSuperAdmin }) {
  // Akun Super Admin disembunyikan dari pengguna lain (hanya tampilan). Logika lain tetap pakai db.pengguna lengkap.
  const daftarPengguna = tampilkanDaftar(db.pengguna, viewerIsSuperAdmin, isSuperAdminEmail);
  // email (huruf kecil) -> data presence akun itu (dipakai/idleMs). Dipakai untuk lencana
  // "Aktif" (sedang dipakai) atau "Diam" (terhubung tapi tidak sedang dipakai) per baris.
  const presenceByEmail = new Map((activeUsers||[]).filter(a => a.email).map(a => [a.email.toLowerCase(), a]));
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({ nama:"", email:"", role:"Viewer", wilayahId:"", bolehFotoToko:false, bolehUbahNamaToko:false, bolehPindahRuteToko:false, bolehTambahToko:false, bolehTentukanRusak:false, langsungDisetujui:false, bebasLokasi:false, bebasFoto:false });
  const f = (k,v) => setForm(p=>({...p,[k]:v}));
  const ROLE_C = { Admin:T.red, Manajer:T.purple, Sales:T.green, Viewer:T.gray600 };

  // Daftar email yang sedang diblokir (pernah dihapus admin sehingga tidak
  // auto-register lagi). Dimuat sekali saat modal dibuka, dan setiap kali
  // ada perubahan (pulihkan), supaya daftar tetap akurat.
  const [showBlocked, setShowBlocked] = useState(false);
  const [blockedList, setBlockedList] = useState([]);
  const [blockedLoading, setBlockedLoading] = useState(false);

  async function muatBlockedList() {
    setBlockedLoading(true);
    const list = await listDeletedUsers();
    setBlockedList(list);
    setBlockedLoading(false);
  }

  function openBlockedModal() {
    setShowBlocked(true);
    muatBlockedList();
  }

  function pulihkanEmail(key) {
    restoreDeletedUser(key);
    setBlockedList(prev => prev.filter(b => b.key !== key));
  }

  const aturanLokasi = pengaturanLokasi(db);
  function ubahWajibLokasi(wajib) {
    // diaktifkanAt: kunjungan yang dibuat sebelum saklar menyala (mis. antrean offline) tidak ikut diwajibkan.
    const isi = { wajib, diaktifkanAt: wajib ? Date.now() : (aturanLokasi?.diaktifkanAt || 0) };
    if (aturanLokasi) updateRecord("pengaturan", "lokasi", isi);
    else addRecord("pengaturan", { id: "lokasi", ...isi });
  }

  const aturanTampilan = pengaturanTampilan(db);
  function ubahUkuran(ukuran) {
    if (aturanTampilan) updateRecord("pengaturan", "tampilan", { ukuran });
    else addRecord("pengaturan", { id: "tampilan", ukuran });
  }

  const aturanFoto = pengaturanFoto(db);
  function ubahWajibFoto(wajib) {
    const isi = { wajib };
    if (aturanFoto) updateRecord("pengaturan", "foto", isi);
    else addRecord("pengaturan", { id: "foto", ...isi });
  }

  // ✅ Saklar akuntansi (jurnal + Neraca lengkap). Mati = bawaan.
  const aturanAkuntansi = pengaturanAkuntansi(db);
  const mulaiAkuntansi = tanggalMulaiAkuntansi(db);
  const [tglMulaiAkunt, setTglMulaiAkunt] = useState("");
  function simpanAkuntansi(isi) {
    if (aturanAkuntansi) updateRecord("pengaturan", "akuntansi", isi);
    else addRecord("pengaturan", { id: "akuntansi", ...isi });
  }
  function aktifkanAkuntansi() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tglMulaiAkunt)) return alert("Pilih tanggal mulai akuntansi dulu.");
    if (tglMulaiAkunt < tglLokal() && !confirm(`Tanggal mulai (${tglMulaiAkunt}) sudah lewat. Transaksi sebelum hari ini TIDAK akan dijurnal, jadi hasilnya baru lengkap kalau Jurnal Pembuka di tanggal itu diisi dengan saldo yang benar. Lanjutkan?`)) return;
    simpanAkuntansi({ mulai: tglMulaiAkunt });
  }
  function matikanAkuntansi() {
    if (!confirm("Matikan akuntansi? Jurnal dan Kas otomatis tidak dibuat lagi. Jurnal yang sudah ada tetap tersimpan.")) return;
    simpanAkuntansi({ mulai: "" });
  }

  const jumlahAdmin = (db.pengguna||[]).filter(p => p.role === "Admin").length;

  function openAdd() { setForm({ nama:"", email:"", role:"Viewer", wilayahId:"", bolehFotoToko:false, bolehUbahNamaToko:false, bolehPindahRuteToko:false, bolehTambahToko:false, bolehTentukanRusak:false, langsungDisetujui:false, bebasLokasi:false, bebasFoto:false }); setModal("add"); }
  function openEdit(row) {
    // SUPER ADMIN: baris ini terkunci total dari UI — tidak ada Admin lain
    // (atau siapapun) yang bisa mengubah role/email-nya lewat tab Pengguna.
    if (isSuperAdminEmail(row.email) && row.id === SUPER_ADMIN_CANONICAL_ID) {
      alert("Akun ini adalah Super Admin tetap dan tidak bisa diubah lewat tab Pengguna.");
      return;
    }
    setForm({ ...row });
    setModal("edit");
  }
  async function submit() {
    if (!form.nama || !form.email) return alert("Nama & Email wajib diisi");
    const emailBaru = form.email.trim().toLowerCase();

    // CEGAH EMAIL DUPLIKAT: pastikan tidak ada baris LAIN dengan email yang
    // sama (case-insensitive), baik saat menambah maupun mengedit.
    const emailSudahDipakai = (db.pengguna||[]).some(p =>
      p.email?.trim().toLowerCase() === emailBaru && p.id !== form.id
    );
    if (emailSudahDipakai) {
      return alert("Email ini sudah terdaftar untuk pengguna lain. Gunakan email yang berbeda, atau edit baris pengguna yang sudah ada.");
    }

    // Tidak boleh membuat/mengubah baris manapun menjadi email Super Admin —
    // baris Super Admin hanya dikelola lewat auto-register & konstanta
    // SUPER_ADMIN_EMAIL di kode, bukan lewat form ini.
    if (isSuperAdminEmail(emailBaru) && !(modal === "edit" && isSuperAdminEmail((db.pengguna||[]).find(p=>p.id===form.id)?.email))) {
      return alert(viewerIsSuperAdmin
        ? "Email ini terdaftar sebagai Super Admin sistem dan tidak bisa didaftarkan manual lewat sini."
        : "Email ini tidak dapat didaftarkan. Gunakan email lain.");
    }

    // Cegah admin terakhir diturunkan rolenya sendiri lewat form edit,
    // supaya sistem tidak pernah kehilangan akses Admin sama sekali.
    if (modal === "edit") {
      const existing = (db.pengguna||[]).find(p => p.id === form.id);
      const sedangMenurunkanAdminTerakhir =
        existing?.role === "Admin" && form.role !== "Admin" && jumlahAdmin <= 1;
      if (sedangMenurunkanAdminTerakhir) {
        return alert("Tidak bisa mengubah role Admin terakhir. Tambahkan Admin lain dahulu sebelum menurunkan role ini.");
      }
    }
    // ✅ FIX: ID baris pengguna WAJIB "U_" + kunci email (sama dengan yang
    // dipakai auto-register). Security rules mencari role lewat ID ini —
    // sebelumnya form ini memakai ID acak sehingga pengguna yang ditambah
    // manual TIDAK PERNAH ditemukan rules dan ditolak untuk semua akses.
    const idBenar = "U_" + encodeEmailKey(emailBaru);
    // Izin foto toko hanya bermakna untuk Sales; role lain selalu false (dan rules hanya mengizinkan Admin menyetel true).
    const wilayahTugas = wilayahPengguna(form);
    if (form.role === "Sales" && !wilayahTugas.length
      && !window.confirm("Sales ini belum diberi wilayah, jadi tidak akan melihat toko maupun data apa pun. Tetap simpan?")) return;
    const dataBaris = { ...form, ...fieldWilayah(wilayahTugas), email: emailBaru, bolehFotoToko: form.role === "Sales" && !!form.bolehFotoToko, bolehUbahNamaToko: form.role === "Sales" && !!form.bolehUbahNamaToko, bolehPindahRuteToko: form.role === "Sales" && !!form.bolehPindahRuteToko, bolehTambahToko: form.role === "Sales" && !!form.bolehTambahToko, bolehTentukanRusak: form.role === "Sales" && !!form.bolehTentukanRusak, langsungDisetujui: form.role === "Sales" && !!form.langsungDisetujui, bebasLokasi: form.role === "Sales" && !!form.bebasLokasi, bebasFoto: form.role === "Sales" && !!form.bebasFoto };
    if (modal === "add") {
      addRecord("pengguna", { ...dataBaris, id: idBenar });
    } else if (form.id === idBenar) {
      updateRecord("pengguna", form.id, dataBaris);
    } else {
      // Email diubah, atau baris lama ber-ID acak → pindahkan ke ID yang benar.
      if (!pindahIdPengguna) return alert("Fitur pemindahan ID belum tersedia.");
      const hasil = await pindahIdPengguna(form.id, { id: idBenar, nama: dataBaris.nama, email: emailBaru, role: dataBaris.role, wilayahId: dataBaris.wilayahId, ...(dataBaris.wilayahIds ? { wilayahIds: dataBaris.wilayahIds } : {}), bolehFotoToko: !!dataBaris.bolehFotoToko, bolehUbahNamaToko: !!dataBaris.bolehUbahNamaToko, bolehPindahRuteToko: !!dataBaris.bolehPindahRuteToko, bolehTambahToko: !!dataBaris.bolehTambahToko, bolehTentukanRusak: !!dataBaris.bolehTentukanRusak, langsungDisetujui: !!dataBaris.langsungDisetujui, bebasLokasi: !!dataBaris.bebasLokasi, bebasFoto: !!dataBaris.bebasFoto });
      if (!hasil.ok) return alert("Gagal menyimpan: " + hasil.message);
    }
    setModal(null);
  }

  // Baris lama yang dibuat lewat form versi sebelumnya (ID acak) → tidak
  // punya akses server. `perluDiperbaiki` = belum ada baris ber-ID benar
  // untuk email itu; `duplikatLama` = sudah ada, jadi baris lama ini sisa
  // duplikat (hapus manual lewat tombol hapus setelah dicek).
  const idBenarDari = (email) => "U_" + encodeEmailKey((email || "").trim().toLowerCase());
  const semuaId = new Set((db.pengguna||[]).map(p => p.id));
  const barisIdLama = daftarPengguna.filter(p => p.email && p.id !== idBenarDari(p.email));
  const perluDiperbaiki = barisIdLama.filter(p => !semuaId.has(idBenarDari(p.email)));
  const duplikatLama = barisIdLama.filter(p => semuaId.has(idBenarDari(p.email)));
  const [memperbaiki, setMemperbaiki] = useState(false);
  async function perbaikiIdLama() {
    if (!pindahIdPengguna) return;
    if (!window.confirm(`Perbaiki ID untuk ${perluDiperbaiki.length} pengguna? Nama, email, role, dan wilayah tidak berubah — hanya ID-nya dipindah supaya akun bisa mengakses server.`)) return;
    setMemperbaiki(true);
    let berhasil = 0; const gagal = [];
    for (const row of perluDiperbaiki) {
      const emailNorm = row.email.trim().toLowerCase();
      const hasil = await pindahIdPengguna(row.id, { id: idBenarDari(emailNorm), nama: row.nama, email: emailNorm, role: row.role, wilayahId: row.wilayahId ?? "", ...(row.wilayahIds ? { wilayahIds: row.wilayahIds } : {}), ...(row.bolehFotoToko ? { bolehFotoToko: true } : {}), ...(row.bolehUbahNamaToko ? { bolehUbahNamaToko: true } : {}), ...(row.bolehPindahRuteToko ? { bolehPindahRuteToko: true } : {}), ...(row.bolehTambahToko ? { bolehTambahToko: true } : {}), ...(row.bolehTentukanRusak ? { bolehTentukanRusak: true } : {}), ...(row.langsungDisetujui ? { langsungDisetujui: true } : {}), ...(row.bebasLokasi ? { bebasLokasi: true } : {}), ...(row.bebasFoto ? { bebasFoto: true } : {}) });
      if (hasil.ok) berhasil++; else gagal.push(`${row.email}: ${hasil.message}`);
    }
    setMemperbaiki(false);
    alert(`Selesai: ${berhasil} berhasil${gagal.length ? `, ${gagal.length} gagal:\n` + gagal.join("\n") : "."}`);
  }
  function hapusPengguna(id) {
    const row = (db.pengguna||[]).find(p => p.id === id);
    if (isSuperAdminEmail(row?.email) && row?.id === SUPER_ADMIN_CANONICAL_ID) {
      alert("Akun Super Admin tidak bisa dihapus.");
      return;
    }
    if (row?.role === "Admin" && jumlahAdmin <= 1) {
      alert("Tidak bisa menghapus Admin terakhir. Tambahkan Admin lain dahulu.");
      return;
    }
    deleteRecord("pengguna", id);
  }

  const wilayahList = [...(db.wilayah||[])].sort((a,b) => String(a.nama).localeCompare(String(b.nama), "id", { numeric:true }));
  const wilayahForm = wilayahPengguna(form);
  function toggleWilayah(id, aktif) {
    const ids = aktif ? [...wilayahForm, id] : wilayahForm.filter(x => x !== id);
    setForm(p => ({ ...p, ...fieldWilayah(ids) }));
  }

  const cols = [
    { key:"id",    label:"ID",    render:v=><code style={{ fontSize:11 }}>{v}</code> },
    { key:"nama",  label:"Nama",  render:(v,row)=>(
        <span style={{ display:"flex", alignItems:"center", gap:6 }}>
          <b>{v}</b>
          {(() => {
            const pr = presenceByEmail.get(row?.email?.toLowerCase());
            if (!pr) return null;
            return pr.dipakai ? (
              <span title="Sedang dipakai" style={{ display:"inline-flex", alignItems:"center", gap:4, fontSize:10, fontWeight:700, color:"#16A34A", background:"#DCFCE7", borderRadius:99, padding:"1px 7px" }}>
                <span style={{ width:6, height:6, borderRadius:"50%", background:"#22C55E" }} /> Aktif
              </span>
            ) : (
              <span title="Terhubung tapi tidak sedang dipakai" style={{ display:"inline-flex", alignItems:"center", gap:4, fontSize:10, fontWeight:700, color:"#64748B", background:"#F1F5F9", borderRadius:99, padding:"1px 7px" }}>
                <span style={{ width:6, height:6, borderRadius:"50%", background:"#CBD5E1" }} /> Diam {teksDiam(pr.idleMs)}
              </span>
            );
          })()}
        </span>
      ) },
    { key:"email", label:"Email", render:v=><span style={{ color:T.blue }}>{v}</span> },
    { key:"role",  label:"Role",  render:(v,row)=>(
        <span style={{ display:"flex", alignItems:"center", gap:6 }}>
          <Badge color={ROLE_C[v]||T.gray600}>{v}</Badge>
          {isSuperAdminEmail(row?.email) && <Badge color={T.gold}><Icon.crown size={10} strokeWidth={2.5} style={{verticalAlign:"-1px", marginRight:2}}/>Super Admin</Badge>}
        </span>
      ) },
    { key:"wilayahId", label:"Wilayah", render:(v,row)=>{
        const ids = wilayahPengguna(row);
        if (!ids.length) return <span style={{ color: row.role==="Sales" ? T.red : T.gray400 }}>{row.role==="Sales" ? "Belum diatur" : "Semua"}</span>;
        return <span style={{ display:"inline-flex", flexWrap:"wrap", gap:4 }}>{ids.map(id => <Badge key={id} color={T.green}>{namaWilayah([id], db.wilayah)}</Badge>)}</span>;
      } },
    { key:"langsungDisetujui", label:"Persetujuan", render:(v,row)=> row.role !== "Sales" ? "—"
        : <Badge color={v ? T.gray600 : T.green}>{v ? "Nonaktif" : "Aktif"}</Badge> },
  ];

  return (
    <div>
      <details style={{ border:`1px solid ${T.gray200}`, borderRadius:12, background:T.white, marginBottom:14 }}>
        <summary style={{ cursor:"pointer", padding:"12px 14px", fontSize:13, fontWeight:700, color:T.gray800, lineHeight:1.6 }}>
          Pengaturan Kunjungan & Akuntansi
          <span style={{ display:"block", fontSize:11.5, fontWeight:500, color:T.gray600 }}>
            Lokasi: {aturanLokasi?.wajib ? "wajib" : "tidak wajib"} · Foto: {aturanFoto?.wajib ? "wajib" : "tidak wajib"} · Akuntansi: {mulaiAkuntansi ? "aktif" : "mati"}
          </span>
        </summary>
        <div style={{ padding:"0 12px" }}>
        <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, background:T.gray50, border:`1px solid ${T.gray200}`, borderRadius:12, padding:"10px 14px", marginBottom:14, cursor:"pointer" }}>
          <input type="checkbox" checked={!!aturanLokasi?.wajib} onChange={e=>ubahWajibLokasi(e.target.checked)} style={{ marginTop:3 }} />
          <span><b>Wajib tag lokasi setiap kunjungan sales</b>
            <span style={{ display:"block", fontSize:11.5, color:T.gray600 }}>Berlaku untuk Tambah Kontrol dan penjualan luar rute. Lokasi hanya terlihat oleh Admin/Manajer. Sales tertentu bisa dikecualikan lewat Edit pengguna.</span></span>
        </label>
        <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, background:T.gray50, border:`1px solid ${T.gray200}`, borderRadius:12, padding:"10px 14px", marginBottom:14, cursor:"pointer" }}>
          <input type="checkbox" checked={!!aturanFoto?.wajib} onChange={e=>ubahWajibFoto(e.target.checked)} style={{ marginTop:3 }} />
          <span><b>Wajib foto setiap kunjungan sales</b>
            <span style={{ display:"block", fontSize:11.5, color:T.gray600 }}>Berlaku untuk Tambah Kontrol: Sales harus melampirkan minimal 1 foto (toko, produk, atau etalase). Tidak berlaku jika foto belum diaktifkan (Cloudinary). Sales tertentu bisa dikecualikan lewat Edit pengguna.</span></span>
        </label>
        <div style={{ fontSize:13, color:T.gray800, background:T.gray50, border:`1px solid ${T.gray200}`, borderRadius:12, padding:"10px 14px", marginBottom:14 }}>
          <b>Ukuran tombol dan kolom di HP</b>
          <span style={{ display:"block", fontSize:11.5, color:T.gray600, margin:"4px 0 8px" }}>Berlaku untuk semua pengguna di layar HP.</span>
          <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
            {Object.entries(UKURAN_TAMPILAN).map(([kunci, u]) => (
              <Btn key={kunci} size="sm" variant={ukuranTampilan(db) === kunci ? "primary" : "secondary"} onClick={()=>ubahUkuran(kunci)}>{u.label}</Btn>
            ))}
          </div>
        </div>
        <div style={{ fontSize:13, color:T.gray800, background:T.gray50, border:`1px solid ${T.gray200}`, borderRadius:12, padding:"10px 14px", marginBottom:14 }}>
          <b>Akuntansi (jurnal & Neraca lengkap)</b>{" "}
          <span style={{ fontSize:11.5, color:mulaiAkuntansi ? T.green : T.gray600, fontWeight:700 }}>{mulaiAkuntansi ? `Aktif sejak ${mulaiAkuntansi}` : "Belum diaktifkan"}</span>
          <span style={{ display:"block", fontSize:11.5, color:T.gray600, margin:"4px 0 8px" }}>
            Mati = Kontrol, Bagi Hasil, dan Hutang/Piutang tetap berjalan tanpa jurnal dan tanpa entri Kas otomatis; tab Kas, Laporan Neraca, Tutup Buku, dan Jurnal Pembuka disembunyikan.
            Kalau diaktifkan, hanya transaksi sejak tanggal mulai yang dijurnal — isi <b>Jurnal Pembuka</b> di tanggal yang sama.
          </span>
          <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
            {!mulaiAkuntansi && (
              <>
                <input type="date" value={tglMulaiAkunt} onChange={e=>setTglMulaiAkunt(e.target.value)}
                  style={{ padding:"6px 10px", border:`1.5px solid ${T.gray200}`, borderRadius:10, fontSize:12, fontFamily:"inherit" }} />
                <Btn size="sm" onClick={aktifkanAkuntansi}>Aktifkan mulai tanggal ini</Btn>
              </>
            )}
            {mulaiAkuntansi && <Btn size="sm" variant="secondary" onClick={matikanAkuntansi}>Matikan akuntansi</Btn>}
          </div>
        </div>
        </div>
      </details>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16, flexWrap:"wrap", gap:12 }}>
        <div>
          <div style={{ fontSize:18, fontWeight:700, color:T.gray800, display:"flex", alignItems:"center", gap:7 }}><Icon.user size={19} strokeWidth={2} /> Manajemen Pengguna</div>
          <div style={{ fontSize:12, color:T.gray400 }}>{daftarPengguna.length} pengguna terdaftar</div>
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <ExportMenu data={daftarPengguna.map(p => ({ ...p, wilayahId: namaWilayah(wilayahPengguna(p), db.wilayah), langsungDisetujui: p.role !== "Sales" ? "" : p.langsungDisetujui ? "Nonaktif" : "Aktif" }))} columns={cols} title="Data Pengguna" filename="pengguna" />
          <Btn variant="secondary" onClick={openBlockedModal} icon={Icon.ban}>Email Diblokir</Btn>
          <Btn onClick={openAdd} icon={Icon.add}>Tambah Pengguna</Btn>
        </div>
      </div>
      {isEmergencyAdmin && (
        <div style={{ background:T.redLt, border:`1.5px solid #FCA5A5`, borderRadius:12, padding:"12px 16px",
          marginBottom:16, fontSize:13, color:T.red, lineHeight:1.6, fontWeight:600 }}>
          <Icon.siren size={15} strokeWidth={2} style={{verticalAlign:"-3px", marginRight:6}} /> Sistem mendeteksi tidak ada satupun pengguna dengan role <b>Admin</b> di database — Anda
          diberi akses Admin <b>sementara</b> agar bisa memperbaiki ini. Segera ubah role akun Anda
          (atau pengguna lain yang tepat) kembali menjadi <b>Admin</b> di tabel di bawah, supaya akses
          Admin permanen tidak hilang lagi.
          {/* ✅ FIX (audit): akses "Admin sementara" di atas cuma tampilan di
              HP — Firebase Rules TIDAK punya cara mengecek "apakah ada baris
              lain yang role-nya Admin" (keterbatasan bahasa rules itu
              sendiri, bukan bisa ditambal dari sini), jadi tombol Simpan di
              bawah kemungkinan besar akan ditolak Firebase ("permission
              denied") walau tampilannya terlihat seperti berhasil. Baris
              peringatan tambahan ini jujur soal itu, supaya orangnya tidak
              bingung berulang kali mencoba hal yang percuma — dan langsung
              diarahkan ke jalan keluar yang benar-benar berfungsi. */}
          <div style={{ marginTop:8, fontWeight:400 }}>
            <Icon.warning size={13} strokeWidth={2.2} style={{ verticalAlign: "-2px", marginRight: 4 }} />Catatan: karena keterbatasan sistem, tombol Simpan di bawah <b>kemungkinan besar akan
            gagal</b> ("permission denied") walau akses sementara ini aktif. Kalau itu terjadi, hubungi
            pengelola sistem/developer aplikasi ini — perbaikan untuk kondisi ini perlu dilakukan
            langsung lewat Firebase Console, bukan lewat aplikasi.
          </div>
        </div>
      )}
      {(perluDiperbaiki.length > 0 || duplikatLama.length > 0) && (
        <div style={{ background:"#FFFBEB", border:"1.5px solid #F59E0B", borderRadius:12, padding:"12px 16px",
          marginBottom:16, fontSize:13, color:"#92400E", lineHeight:1.6 }}>
          {perluDiperbaiki.length > 0 && (
            <div style={{ display:"flex", alignItems:"center", gap:12, flexWrap:"wrap" }}>
              <div style={{ flex:1, minWidth:220 }}>
                <b>{perluDiperbaiki.length} pengguna memakai ID lama</b> (dibuat lewat "Tambah Pengguna" versi sebelumnya):
                {" "}{perluDiperbaiki.map(p => p.email).join(", ")}. Akun ini <b>tidak punya akses ke server</b> sampai ID-nya diperbaiki.
              </div>
              <Btn size="sm" onClick={perbaikiIdLama} disabled={memperbaiki}>{memperbaiki ? "Memperbaiki…" : "Perbaiki ID"}</Btn>
            </div>
          )}
          {duplikatLama.length > 0 && (
            <div style={{ marginTop: perluDiperbaiki.length > 0 ? 8 : 0 }}>
              {duplikatLama.length} baris lama duplikat dari akun yang sudah ber-ID benar ({duplikatLama.map(p => p.email).join(", ")}).
              Periksa lalu hapus baris berID lama-nya secara manual.
            </div>
          )}
        </div>
      )}
      <div style={{ background:T.blueLt, border:`1px solid #BFDBFE`, borderRadius:12, padding:"10px 14px",
        marginBottom:16, fontSize:12, color:T.gray600, lineHeight:1.6 }}>
        <Icon.idea size={14} strokeWidth={2} style={{verticalAlign:"-2px", marginRight:5}} /> Akun Google baru yang login langsung muncul otomatis di tabel di bawah dengan role <b>Viewer</b> —
        tidak perlu input manual nama/email. Viewer <b>belum bisa melihat data</b> maupun mengubah apa pun.
        Admin cukup ubah role-nya lewat tombol Edit (Admin/Manajer/Sales) untuk memberi akses. Tab ini (Pengguna) khusus untuk <b>Admin</b>,
        dan akun milik sistem tidak bisa diubah/dihapus siapapun lewat tab ini.
      </div>
      <Card padding={0}>
        <Table columns={cols} data={daftarPengguna} onEdit={openEdit}
          onDelete={hapusPengguna} />
      </Card>
      {modal && (
        <Modal title={modal==="add"?"Tambah Pengguna":"Edit Pengguna"} onClose={()=>setModal(null)}>
          <Input label="Nama Lengkap" value={form.nama} onChange={v=>f("nama",v)} required />
          <Input label="Email" value={form.email} onChange={v=>f("email",v)} type="email" required />
          <Input label="Role" value={form.role} onChange={v=>f("role",v)}
            options={["Admin","Manajer","Sales","Viewer"].map(r=>({ value:r, label:r }))} />
          {(form.role === "Sales" || form.role === "Viewer") && (
            <div style={{ marginBottom:14 }}>
              <div style={{ fontSize:12, fontWeight:600, color:T.gray600, marginBottom:4 }}>Wilayah Tugas (boleh lebih dari satu)</div>
              <div style={{ fontSize:11.5, color:T.gray600, marginBottom:8 }}>
                {form.role === "Sales" ? "Sales hanya melihat dan mengisi data di wilayah yang dicentang." : "Kosongkan agar Viewer melihat semua wilayah."}
              </div>
              <div style={{ display:"flex", flexWrap:"wrap", gap:6, maxHeight:180, overflowY:"auto" }}>
                {wilayahList.map(w => {
                  const aktif = wilayahForm.includes(w.id);
                  return (
                    <label key={w.id} style={{ display:"flex", alignItems:"center", gap:6, padding:"6px 10px", cursor:"pointer",
                      border:`1.5px solid ${aktif?T.green:T.gray200}`, background:aktif?T.greenLt:T.white, borderRadius:10, fontSize:13 }}>
                      <input type="checkbox" checked={aktif} onChange={e=>toggleWilayah(w.id, e.target.checked)} style={{ accentColor:T.green }} />
                      {w.nama}
                    </label>
                  );
                })}
                {!wilayahList.length && <span style={{ fontSize:12, color:T.gray400 }}>Belum ada data wilayah.</span>}
              </div>
            </div>
          )}
          {form.role === "Sales" && (
            <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, margin:"4px 0 12px", cursor:"pointer" }}>
              <input type="checkbox" checked={!!form.bolehFotoToko} onChange={e=>f("bolehFotoToko", e.target.checked)} style={{ marginTop:3 }} />
              <span><b>Boleh menambah/mengganti foto toko</b> di Master Toko
                <span style={{ display:"block", fontSize:11.5, color:T.gray600 }}>Hanya foto toko di wilayahnya sendiri. Tidak membuka akses ubah data toko lainnya.</span></span>
            </label>
          )}
          {form.role === "Sales" && (
            <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, margin:"4px 0 12px", cursor:"pointer" }}>
              <input type="checkbox" checked={!!form.bolehUbahNamaToko} onChange={e=>f("bolehUbahNamaToko", e.target.checked)} style={{ marginTop:3 }} />
              <span><b>Boleh mengubah nama toko</b> di Master Toko
                <span style={{ display:"block", fontSize:11.5, color:T.gray600 }}>Hanya nama toko di wilayahnya sendiri. Rute, status, produk, dan stok tidak ikut terbuka.</span></span>
            </label>
          )}
          {form.role === "Sales" && (
            <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, margin:"4px 0 12px", cursor:"pointer" }}>
              <input type="checkbox" checked={!!form.bolehPindahRuteToko} onChange={e=>f("bolehPindahRuteToko", e.target.checked)} style={{ marginTop:3 }} />
              <span><b>Boleh memindah toko ke rute lain</b> di Master Toko
                <span style={{ display:"block", fontSize:11.5, color:T.gray600 }}>Hanya toko di wilayahnya, dan hanya ke rute di wilayahnya sendiri. Status, produk, dan stok tidak ikut terbuka.</span></span>
            </label>
          )}
          {form.role === "Sales" && (
            <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, margin:"4px 0 12px", cursor:"pointer" }}>
              <input type="checkbox" checked={!!form.bolehTambahToko} onChange={e=>f("bolehTambahToko", e.target.checked)} style={{ marginTop:3 }} />
              <span><b>Boleh menambah toko baru</b> di tab Toko dan Kontrol
                <span style={{ display:"block", fontSize:11.5, color:T.gray600 }}>Hanya ke rute di wilayah tugasnya sendiri, dengan status Aktif/Baru. Mengubah/menghapus toko yang sudah ada tetap lewat izin lain atau Admin.</span></span>
            </label>
          )}
          {form.role === "Sales" && (
            <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, margin:"4px 0 12px", cursor:"pointer" }}>
              <input type="checkbox" checked={!!form.bolehTentukanRusak} onChange={e=>f("bolehTentukanRusak", e.target.checked)} style={{ marginTop:3 }} />
              <span><b>{"Boleh menentukan produk rusak dibayar"}</b>{" (toko atau sales) di tab Kontrol"}<span style={{ display:"block", fontSize:11.5, color:T.gray600 }}>{"Pilihan Sales hanya berupa pengajuan: muncul di banner persetujuan dan baru tercatat di Hutang/Piutang dan jurnal setelah Admin/Manajer menyetujui. Entri seperti ini tidak disetujui otomatis."}</span></span>
            </label>
          )}
          {form.role === "Sales" && (
            <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, margin:"4px 0 12px", cursor:"pointer" }}>
              <input type="checkbox" checked={!form.langsungDisetujui} onChange={e=>f("langsungDisetujui", !e.target.checked)} style={{ marginTop:3 }} />
              <span><b>Wajib persetujuan Admin/Manajer</b>
                <span style={{ display:"block", fontSize:11.5, color:T.gray600 }}>Jika dimatikan, Kontrol, Penyesuaian/Koreksi Stok, dan Tarik Toko dari Sales ini langsung berlaku. Pengajuan yang sudah menunggu tetap perlu ditinjau. Hapus catatan Kontrol lama tetap perlu persetujuan.</span></span>
            </label>
          )}
          {form.role === "Sales" && (
            <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, margin:"4px 0 12px", cursor:"pointer" }}>
              <input type="checkbox" checked={!!form.bebasLokasi} onChange={e=>f("bebasLokasi", e.target.checked)} style={{ marginTop:3 }} />
              <span><b>Bebaskan dari wajib tag lokasi</b></span>
            </label>
          )}
          {form.role === "Sales" && (
            <label style={{ display:"flex", alignItems:"flex-start", gap:8, fontSize:13, color:T.gray800, margin:"4px 0 12px", cursor:"pointer" }}>
              <input type="checkbox" checked={!!form.bebasFoto} onChange={e=>f("bebasFoto", e.target.checked)} style={{ marginTop:3 }} />
              <span><b>Bebaskan dari wajib foto kunjungan</b></span>
            </label>
          )}
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Batal</Btn>
            <Btn onClick={submit}>{modal==="add"?"Simpan":"Update"}</Btn>
          </div>
        </Modal>
      )}
      {showBlocked && (
        <Modal title={<><Icon.ban size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Email Diblokir</>} onClose={()=>setShowBlocked(false)} width={560}>
          <div style={{ fontSize:12, color:T.gray600, lineHeight:1.6, marginBottom:16 }}>
            Email di bawah ini pernah dihapus dari tabel Pengguna, sehingga <b>tidak akan
            otomatis terdaftar ulang</b> walaupun pemiliknya login kembali dengan akun
            Google yang sama. Klik <b>Pulihkan</b> untuk mengizinkan email tersebut
            kembali ter-auto-register (sebagai role Viewer) saat login berikutnya.
          </div>
          {blockedLoading ? (
            <div style={{ textAlign:"center", padding:24, color:T.gray400, fontSize:13 }}>Memuat…</div>
          ) : blockedList.length === 0 ? (
            <div style={{ textAlign:"center", padding:24, color:T.gray400, fontSize:13 }}>
              Tidak ada email yang diblokir saat ini.
            </div>
          ) : (
            <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
              {blockedList.map(b => (
                <div key={b.key} style={{ display:"flex", alignItems:"center", justifyContent:"space-between",
                  background:T.gray50, border:`1px solid ${T.gray200}`, borderRadius:12, padding:"10px 14px" }}>
                  <span style={{ fontSize:13, color:T.gray800, wordBreak:"break-all" }}>{b.email}</span>
                  <Btn size="sm" variant="secondary" onClick={()=>pulihkanEmail(b.key)}>Pulihkan</Btn>
                </div>
              ))}
            </div>
          )}
          <div style={{ display:"flex", justifyContent:"flex-end", marginTop:16 }}>
            <Btn variant="secondary" onClick={()=>setShowBlocked(false)}>Tutup</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
//  MAIN APP
// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
//  LOGIN PAGE
// ─────────────────────────────────────────────

// ✅ PERFORMA: lihat komentar di Dashboard.jsx untuk alasan React.memo di sini.
export const TabPengguna = React.memo(TabPenggunaImpl);
