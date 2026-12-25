import React, { useEffect, useRef, useState } from "react";
import { T } from "../theme/tokens";
import {
  SLOT_FOTO, fieldFoto, fotoAktif, urlThumb, urlPenuh, WAJIB_KAMERA,
  urlFotoTokoPenuh, tambahFotoTokoAntrean, hapusAntreanFotoToko,
  daftarAntreanFoto, langgananAntreanFoto, cobaFolderLain,
} from "../lib/fotoKunjungan";
import { Btn, Modal } from "./ui";
import { Icon } from "../theme/icons.jsx";

// Pratinjau lokal dari File draft; object URL dilepas saat file berganti/unmount.
function usePratinjau(file) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) { setUrl(""); return undefined; }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}

const kotak = { width: 96, height: 96, borderRadius: 10, objectFit: "cover", border: `1px solid ${T.gray200 || "#E5E7EB"}`, background: "#F3F4F6" };

// Dua pintu masuk: "Kamera" (capture) dan "Galeri" (pemilih file biasa). Galeri disembunyikan
// kalau build diset VITE_FOTO_WAJIB_KAMERA=true.
function TombolAmbil({ onFile, tampilGaleri = !WAJIB_KAMERA }) {
  const kam = useRef(null), gal = useRef(null);
  const kecil = { display: "inline-flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, padding: 0, borderRadius: 8, border: `1px solid ${T.gray200}`, background: "#fff", color: T.gray800, cursor: "pointer" };
  const ambil = (e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 6 }}>
      <button type="button" style={kecil} onClick={() => kam.current?.click()} aria-label="Ambil foto dengan kamera" title="Kamera"><Icon.camera size={17} strokeWidth={2} /></button>
      {tampilGaleri && <button type="button" style={kecil} onClick={() => gal.current?.click()} aria-label="Pilih foto dari galeri" title="Galeri"><Icon.image size={17} strokeWidth={2} /></button>}
      <input ref={kam} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={ambil} />
      <input ref={gal} type="file" accept="image/*" style={{ display: "none" }} onChange={ambil} />
    </div>
  );
}

function SlotInput({ slot, file, tokenAda, kontrolId, onPilih, onHapus }) {
  const pratinjau = usePratinjau(file);
  const thumbLama = !file && tokenAda ? urlThumb(kontrolId, slot.key, tokenAda) : "";
  const gambar = pratinjau || thumbLama;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, width: 104, minWidth: 0 }}>
      {gambar
        ? <img src={gambar} alt={slot.label} onError={cobaFolderLain} style={kotak} />
        : <div style={{ ...kotak, display: "flex", alignItems: "center", justifyContent: "center", color: T.gray400 || "#9CA3AF", borderStyle: "dashed" }}><Icon.camera size={28} strokeWidth={1.6} /></div>}
      <TombolAmbil onFile={(f) => onPilih(slot.key, f)} />
      <div style={{ fontSize: 12, fontWeight: 600, textAlign: "center", color: T.gray800 }}>{slot.label}</div>
      <div style={{ fontSize: 10.5, color: T.gray600, textAlign: "center", lineHeight: 1.2 }}>
        {file ? "Siap dikirim" : tokenAda ? "Tersimpan" : slot.hint}
      </div>
      {file && <button type="button" onClick={() => onHapus(slot.key)}
        style={{ fontSize: 11, color: "#DC2626", background: "none", border: "none", cursor: "pointer", padding: 0 }}>Batalkan</button>}
    </div>
  );
}

// Dipakai di modal Tambah/Edit Kontrol. `draft` = { toko: File, ... } (state TERPISAH dari `form`,
// supaya File tidak ikut ter-spread ke record RTDB lewat `{ ...form }`).
export function FotoKunjunganInput({ draft, setDraft, record, kontrolId, wajib = false }) {
  if (!fotoAktif()) return null;
  const pilih = (key, file) => setDraft(p => ({ ...p, [key]: file }));
  const hapus = (key) => setDraft(p => { const n = { ...p }; delete n[key]; return n; });
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: wajib ? T.red : T.gray800, marginBottom: 2 }}>{wajib ? "Foto Kunjungan (wajib, minimal 1 foto)" : "Foto Kunjungan (opsional)"}</div>
      <div style={{ fontSize: 11.5, color: T.gray600, marginBottom: 8 }}>
        Foto dikompres otomatis & dikirim di latar belakang — aman walau sinyal lemah.
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {SLOT_FOTO.map(s => (
          <SlotInput key={s.key} slot={s} file={draft?.[s.key]} tokenAda={record?.[fieldFoto(s.key)]}
            kontrolId={kontrolId} onPilih={pilih} onHapus={hapus} />
        ))}
      </div>
    </div>
  );
}

// Thumbnail di detail kontrol + lightbox. Menampilkan "menunggu dikirim" kalau masih di antrean lokal.
// Foto yang sudah dihapus manual di Cloudinary (gambar gagal dimuat) tampil sebagai kotak "dihapus",
// bukan gambar rusak. Admin/Manajer (`bisaLepas` + `onLepas(rec, [field])`) bisa melepas token foto
// satu per satu atau semuanya — hanya mengosongkan field di RTDB, file di Cloudinary tidak tersentuh.
export function FotoKunjunganGaleri({ rec, bisaLepas = false, onLepas, ukuran = 72 }) {
  const [antre, setAntre] = useState([]);
  const [buka, setBuka] = useState(null);
  const [rusak, setRusak] = useState({}); // { [slotKey+token]: true }
  useEffect(() => {
    let hidup = true;
    const muat = () => daftarAntreanFoto().then(a => { if (hidup) setAntre(a.filter(x => x.jenis === "kontrol" && x.refId === rec.id)); });
    muat();
    const lepas = langgananAntreanFoto(muat);
    return () => { hidup = false; lepas(); };
  }, [rec.id]);
  if (!fotoAktif()) return null;
  const ada = SLOT_FOTO.filter(s => rec[fieldFoto(s.key)]);
  if (!ada.length && !antre.length) return null;
  const idRusak = (s) => `${s.key}:${rec[fieldFoto(s.key)]}`;
  const lepasSatu = (s) => {
    if (!window.confirm(`Lepas ${s.label.toLowerCase()} dari kontrol ini?\n\nHanya menghapus tampilannya di aplikasi. File di Cloudinary tidak ikut terhapus.`)) return;
    onLepas(rec, [fieldFoto(s.key)]); setBuka(null);
  };
  const lepasSemua = () => {
    if (!window.confirm(`Lepas ${ada.length} foto dari kontrol ini?\n\nHanya menghapus tampilannya di aplikasi. File di Cloudinary tidak ikut terhapus.`)) return;
    onLepas(rec, ada.map(s => fieldFoto(s.key))); setBuka(null);
  };
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        {ada.map(s => rusak[idRusak(s)] ? (
          <div key={s.key} style={{ textAlign: "center" }}>
            <div style={{ ...kotak, width: ukuran, height: ukuran, borderStyle: "dashed", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: T.gray600, padding: 4, boxSizing: "border-box", lineHeight: 1.2 }}>Foto sudah dihapus</div>
            <div style={{ fontSize: 10.5, color: T.gray600 }}>{s.label.replace("Foto ", "")}</div>
            {bisaLepas && onLepas && <button type="button" onClick={() => onLepas(rec, [fieldFoto(s.key)])}
              style={{ fontSize: 10.5, color: "#DC2626", background: "none", border: "none", cursor: "pointer", padding: 0 }}>Bersihkan</button>}
          </div>
        ) : (
          <button key={s.key} type="button" onClick={() => setBuka({ s, token: rec[fieldFoto(s.key)] })}
            style={{ padding: 0, border: "none", background: "none", cursor: "pointer", textAlign: "center" }}>
            <img src={urlThumb(rec.id, s.key, rec[fieldFoto(s.key)])} alt={s.label} loading="lazy"
              onError={(e) => cobaFolderLain(e, () => setRusak(p => ({ ...p, [idRusak(s)]: true })))}
              style={{ ...kotak, width: ukuran, height: ukuran }} />
            <div style={{ fontSize: 10.5, color: T.gray600 }}>{s.label.replace("Foto ", "")}</div>
          </button>
        ))}
        {bisaLepas && onLepas && ada.length > 1 && (
          <button type="button" onClick={lepasSemua}
            style={{ fontSize: 11, color: "#DC2626", background: "none", border: "none", cursor: "pointer", padding: "0 4px 14px" }}>Lepas semua</button>
        )}
      </div>
      {antre.length > 0 && (
        <div style={{ fontSize: 11.5, color: "#92400E", marginTop: 4 }}>
          <Icon.hourglass size={12} strokeWidth={2} style={{ verticalAlign: "-2px" }} /> {antre.length} foto menunggu dikirim{antre.some(a => a.error) ? ` (percobaan ulang otomatis — ${antre.find(a => a.error).error})` : ""}
        </div>
      )}
      {buka && (
        <div onClick={() => setBuka(null)} role="dialog" aria-label={buka.s.label}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.85)", zIndex: 10000, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <img src={urlPenuh(rec.id, buka.s.key, buka.token)} alt={buka.s.label}
            onError={(e) => cobaFolderLain(e, () => { setRusak(p => ({ ...p, [idRusak(buka.s)]: true })); setBuka(null); })}
            style={{ maxWidth: "100%", maxHeight: "85vh", borderRadius: 8 }} />
          <div style={{ color: "#fff", fontSize: 13, marginTop: 10 }}>{buka.s.label} — ketuk untuk menutup</div>
          {bisaLepas && onLepas && (
            <button type="button" onClick={(e) => { e.stopPropagation(); lepasSatu(buka.s); }}
              style={{ marginTop: 12, fontSize: 13, color: "#fff", background: "#DC2626", border: "none", borderRadius: 8, padding: "8px 16px", cursor: "pointer" }}>
              Lepas foto ini
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Input foto untuk form TAMBAH toko (Master Toko & Tambah Toko cepat di Kontrol).
// `file` = File draft (state TERPISAH dari form toko, supaya File tidak ikut ke-spread ke record RTDB).
// Setelah toko disimpan, pemanggil menjalankan tambahFotoTokoAntrean({ tokoId, file }) — alur yang sama
// dengan FotoTokoModal (kompres → antrean IndexedDB → Cloudinary → token ditulis ke field `fotoToko`).
// Hanya ditampilkan untuk yang berhak (lihat `bisaUbah`), sama dengan aturan tombol "＋ Foto" di Master Toko.
export function FotoTokoBaruInput({ file, setFile, bisaUbah = true }) {
  const pratinjau = usePratinjau(file);
  if (!fotoAktif() || !bisaUbah) return null;
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: T.gray600, marginBottom: 6 }}>Foto Toko (opsional)</div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {pratinjau
          ? <img src={pratinjau} alt="Foto toko" style={kotak} />
          : <div style={{ ...kotak, display: "flex", alignItems: "center", justifyContent: "center", color: T.gray400 || "#9CA3AF", borderStyle: "dashed" }}><Icon.camera size={28} strokeWidth={1.6} /></div>}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <TombolAmbil onFile={setFile} />
          <div style={{ fontSize: 11, color: T.gray600, lineHeight: 1.3 }}>
            {file ? "Siap dikirim setelah toko disimpan" : "Tampak depan toko. Dikompres otomatis & dikirim di latar belakang."}
          </div>
          {file && <button type="button" onClick={() => setFile(null)}
            style={{ fontSize: 11, color: "#DC2626", background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left" }}>Batalkan</button>}
        </div>
      </div>
    </div>
  );
}

// ── Foto MASTER toko (data toko) ────────────────────────────────────────
// Modal kecil dari tabel Master Toko. `bisaUbah` = Admin/Manajer, atau Sales yang diberi izin
// `bolehFotoToko` oleh Admin (Tab Pengguna). Tanpa izin → hanya melihat.
export function FotoTokoModal({ toko, bisaUbah, onClose, updateRecord }) {
  const [file, setFile] = useState(null);
  const [antre, setAntre] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const pratinjau = usePratinjau(file);
  useEffect(() => {
    let hidup = true;
    const muat = () => daftarAntreanFoto().then(a => { if (hidup) setAntre(a.some(x => x.jenis === "toko" && x.refId === toko.id)); });
    muat();
    const lepas = langgananAntreanFoto(muat);
    return () => { hidup = false; lepas(); };
  }, [toko.id]);
  const lama = toko.fotoToko ? urlFotoTokoPenuh(toko.id, toko.fotoToko) : "";
  const gambar = pratinjau || lama;
  async function simpan() {
    if (!file) return;
    setSibuk(true);
    try { await tambahFotoTokoAntrean({ tokoId: toko.id, file }); setFile(null); onClose(); }
    catch (e) { alert(`Foto gagal disiapkan: ${e?.message || e}`); }
    finally { setSibuk(false); }
  }
  // Hapus = lepas token `fotoToko` dari data toko (+ batalkan foto yang masih antre). File di Cloudinary
  // tidak ikut terhapus (upload unsigned dari klien tidak boleh menghapus) — tapi tidak lagi ditampilkan.
  async function hapus() {
    if (!window.confirm(`Hapus foto toko "${toko.nama}"?`)) return;
    setSibuk(true);
    try {
      await hapusAntreanFotoToko(toko.id);
      if (toko.fotoToko && updateRecord) updateRecord("toko", toko.id, { fotoToko: null });
      setFile(null); onClose();
    } catch (e) { alert(`Foto gagal dihapus: ${e?.message || e}`); }
    finally { setSibuk(false); }
  }
  const bisaHapus = bisaUbah && !!updateRecord && (!!toko.fotoToko || antre);
  return (
    <Modal title={`Foto Toko — ${toko.nama}`} onClose={onClose} width={440}>
      {!fotoAktif() && <div style={{ fontSize: 12, color: "#92400E" }}>Fitur foto belum dikonfigurasi (Cloudinary).</div>}
      {fotoAktif() && (
        <>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 10 }}>
            {gambar
              ? <img src={gambar} alt={toko.nama} onError={cobaFolderLain} style={{ maxWidth: "100%", maxHeight: 320, borderRadius: 10, border: `1px solid ${T.gray200}` }} />
              : <div style={{ ...kotak, width: 160, height: 160, display: "flex", alignItems: "center", justifyContent: "center", color: T.gray400 || "#9CA3AF" }}><Icon.camera size={44} strokeWidth={1.5} /></div>}
          </div>
          {antre && <div style={{ fontSize: 11.5, color: "#92400E", textAlign: "center", marginBottom: 8 }}><Icon.hourglass size={12} strokeWidth={2} style={{ verticalAlign: "-2px" }} /> Foto baru menunggu dikirim (otomatis saat online)</div>}
          {!gambar && !bisaUbah && <div style={{ fontSize: 12, color: T.gray600, textAlign: "center" }}>Belum ada foto untuk toko ini.</div>}
          {bisaUbah ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
              <TombolAmbil onFile={setFile} />
              <div style={{ display: "flex", gap: 10 }}>
                <Btn variant="secondary" onClick={onClose}>Tutup</Btn>
                <Btn onClick={simpan} disabled={!file || sibuk}>{sibuk ? "Menyiapkan..." : "Simpan Foto"}</Btn>
              </div>
              {bisaHapus && (
                <button type="button" onClick={hapus} disabled={sibuk}
                  style={{ fontSize: 12, color: "#DC2626", background: "none", border: "none", cursor: "pointer", padding: 4 }}>
                  Hapus Foto
                </button>
              )}
            </div>
          ) : (
            <div style={{ textAlign: "center" }}><Btn variant="secondary" onClick={onClose}>Tutup</Btn>
              <div style={{ fontSize: 11, color: T.gray600, marginTop: 8 }}>Hubungi Admin jika perlu izin mengganti foto toko.</div></div>
          )}
        </>
      )}
    </Modal>
  );
}
