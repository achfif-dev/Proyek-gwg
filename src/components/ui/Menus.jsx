import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { T } from "../../theme/tokens";
import { Btn, Modal, Badge } from "./Primitives";
import { exportCSV, exportExcel, exportHTML, exportJSON, exportPDF, exportJPG, exportWhatsApp, buildWhatsAppParts, WA_BANYAK_BAGIAN, WA_UKURAN_PILIHAN, WA_AMAN_KIRIM, getWaUkuran, setWaUkuran } from "../../lib/exportUtils";
import { shareTextWhatsApp, salinTeks } from "../../lib/fileSave";
import { Icon } from "../../theme/icons.jsx";

export function useClampedMenuPosition(open, anchorRef, menuWidth = 230) {
  const [style, setStyle] = useState(null);
  useLayoutEffect(() => {
    if (!open || !anchorRef.current) { setStyle(null); return; }
    const update = () => {
      const rect = anchorRef.current.getBoundingClientRect();
      const margin = 8;
      const width = Math.min(menuWidth, window.innerWidth - margin * 2);
      let left = rect.right - width; // default: rata kanan ke tombol
      left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
      setStyle({ position:"fixed", top: rect.bottom + 4, left, width });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, menuWidth]);
  return style;
}

// Menu "hamburger" dipakai di header aplikasi untuk mengelompokkan tombol
// aksi admin (Backup Cepat, Backup, Reset DB) supaya header tidak penuh /
// berantakan di layar HP. Posisinya memakai hook clamped yang sama supaya
// selalu terlihat penuh di dalam layar.
export function HeaderMenu({ items, icon: IconComp = Icon.menu, title="Menu" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const menuStyle = useClampedMenuPosition(open, ref, 240);
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);
  if (!items?.length) return null;
  return (
    <div ref={ref} style={{ position:"relative", display:"inline-block" }}>
      <button onClick={() => setOpen(o=>!o)} title={title}
        style={{ display:"flex", alignItems:"center", justifyContent:"center", width:34, height:34,
          background:"rgba(255,255,255,.12)", color:"#fff", border:"1px solid rgba(255,255,255,.2)",
          borderRadius:T.radiusSm, cursor:"pointer", transition:T.transition, fontFamily:"inherit" }}>
        <IconComp size={18} strokeWidth={2} />
      </button>
      {open && menuStyle && (
        <div style={{ ...menuStyle, background:T.white, border:`1px solid ${T.gray200}`,
          borderRadius:12, boxShadow:"0 8px 24px rgba(0,0,0,.16)", zIndex:250, overflow:"hidden",
          maxHeight:"75vh", overflowY:"auto" }}>
          {items.map((it, i) => (
            it.divider ? (
              <div key={i} style={{ borderTop:`1px solid ${T.gray200}`, margin:"4px 0" }} />
            ) : (
              <button key={i} onClick={() => { it.onClick?.(); setOpen(false); }}
                style={{ display:"flex", alignItems:"center", gap:8, width:"100%", padding:"10px 16px", textAlign:"left", border:"none",
                  background: it.active ? T.greenLt : "none", cursor:"pointer", fontSize:13, fontFamily:"inherit",
                  fontWeight: it.active ? 700 : 400,
                  color: it.danger ? T.red : (it.active ? T.green : T.gray800),
                  borderBottom: i<items.length-1 ? `1px solid ${T.gray100}` : "none" }}
                onMouseEnter={e => e.currentTarget.style.background = it.danger ? T.redLt : (it.active ? T.greenLt : T.gray50)}
                onMouseLeave={e => e.currentTarget.style.background = it.active ? T.greenLt : "none"}>
                {it.icon && <it.icon size={15} strokeWidth={2} style={{flexShrink:0}} />}
                {it.active && <Icon.check size={13} strokeWidth={2.5} style={{flexShrink:0}} />}
                {it.label}
              </button>
            )
          ))}
        </div>
      )}
    </div>
  );
}

// Import Menu Component — Download Template & Upload Excel
export function ImportMenu({ label="Import", onTemplate, onParseRows }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(null); // { title, message, dupList, onConfirm }
  const fileRef = useRef(null);
  const ref = useRef(null);
  const menuStyle = useClampedMenuPosition(open, ref, 230);
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = new Uint8Array(ev.target.result);
        const XLSX = await import("xlsx");
        const wb = XLSX.read(data, { type:"array" });
        const sheetName = wb.SheetNames.find(n=>!/petunjuk/i.test(n)) || wb.SheetNames[0];
        const sheet = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(sheet, { defval:"" });
        const res = onParseRows(rows);
        // Jika hasil parsing menemukan baris yang berpotensi duplikat, jangan
        // langsung commit — tanyakan dulu ke user mau tetap ditambahkan atau
        // dilewati, baru tampilkan hasil akhir setelah dikonfirmasi.
        if (res && res.needsConfirm) setPending(res);
        else setResult(res);
      } catch (err) {
        setResult({ added:0, skipped:0, errors:["Gagal membaca file: " + err.message] });
      }
    };
    reader.onerror = () => setResult({ added:0, skipped:0, errors:["Gagal membaca file."] });
    reader.readAsArrayBuffer(file);
  }

  function resolvePending(includeDuplicates) {
    const finalRes = pending.onConfirm(includeDuplicates);
    setPending(null);
    setResult(finalRes);
  }

  return (
    <div ref={ref} style={{ position:"relative", display:"inline-block" }}>
      <Btn variant="secondary" size="sm" icon={Icon.download} onClick={() => setOpen(!open)}>{label}</Btn>
      {open && menuStyle && (
        <div style={{ ...menuStyle, background:T.white, border:`1px solid ${T.gray200}`,
          borderRadius:12, boxShadow:"0 8px 24px rgba(0,0,0,.12)", zIndex:200, overflow:"hidden" }}>
          <button onClick={() => { onTemplate(); setOpen(false); }}
            style={{ display:"flex", alignItems:"center", gap:8, width:"100%", padding:"10px 16px", textAlign:"left", border:"none",
              background:"none", cursor:"pointer", fontSize:13, fontFamily:"inherit", color:T.gray800,
              borderBottom:`1px solid ${T.gray100}` }}
            onMouseEnter={e => e.currentTarget.style.background=T.gray50}
            onMouseLeave={e => e.currentTarget.style.background="none"}>
            <Icon.arrowDown size={15} strokeWidth={2} /> Download Template Excel
          </button>
          <button onClick={() => { fileRef.current?.click(); setOpen(false); }}
            style={{ display:"flex", alignItems:"center", gap:8, width:"100%", padding:"10px 16px", textAlign:"left", border:"none",
              background:"none", cursor:"pointer", fontSize:13, fontFamily:"inherit", color:T.gray800 }}
            onMouseEnter={e => e.currentTarget.style.background=T.gray50}
            onMouseLeave={e => e.currentTarget.style.background="none"}>
            <Icon.arrowUp size={15} strokeWidth={2} /> Upload File Excel
          </button>
        </div>
      )}
      <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display:"none" }} onChange={handleFile} />
      {pending && (
        <Modal title={pending.title || <><Icon.warning size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Data Duplikat Ditemukan</>} onClose={()=>setPending(null)}>
          <div style={{ fontSize:13, color:T.gray800, marginBottom:10 }}>{pending.message}</div>
          <div style={{ maxHeight:220, overflow:"auto", fontSize:12, color:T.red, background:T.redLt,
            borderRadius:10, padding:"10px 12px", lineHeight:1.7, marginBottom:14 }}>
            {pending.dupList.map((d,i) => <div key={i}>• {d}</div>)}
          </div>
          <div style={{ fontSize:12, color:T.gray400, marginBottom:14 }}>
            Pilih "Lewati Duplikat" (disarankan) agar tidak ada nama toko yang sama dalam satu rute,
            atau "Tetap Tambahkan Semua" jika duplikat ini memang disengaja.
          </div>
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", flexWrap:"wrap" }}>
            <Btn variant="secondary" onClick={()=>setPending(null)}>Batalkan Impor</Btn>
            <Btn variant="danger" onClick={()=>resolvePending(true)}>Tetap Tambahkan Semua</Btn>
            <Btn onClick={()=>resolvePending(false)}>Lewati Duplikat</Btn>
          </div>
        </Modal>
      )}
      {result && (
        <Modal title={<><Icon.rekap size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Hasil Import Excel</>} onClose={()=>setResult(null)}>
          <div style={{ display:"flex", gap:8, marginBottom:14, flexWrap:"wrap" }}>
            <Badge color={T.green}>{result.added} berhasil ditambahkan</Badge>
            {result.skipped > 0 && <Badge color={T.red}>{result.skipped} baris dilewati</Badge>}
          </div>
          {result.errors?.length > 0 && (
            <div style={{ maxHeight:260, overflow:"auto", fontSize:12, color:T.red, background:T.redLt,
              borderRadius:10, padding:"10px 12px", lineHeight:1.7 }}>
              {result.errors.map((e,i) => <div key={i}>• {e}</div>)}
            </div>
          )}
          {result.errors?.length===0 && result.added>0 && (
            <div style={{ fontSize:13, color:T.green, fontWeight:600, display:"flex", alignItems:"center", gap:6 }}>
              <Icon.checkCircle size={16} strokeWidth={2} /> Semua baris berhasil diimpor tanpa error.
            </div>
          )}
          <div style={{ display:"flex", justifyContent:"flex-end", marginTop:16 }}>
            <Btn onClick={()=>setResult(null)}>Tutup</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

// Export Menu Component
// exportData / exportCols: data & kolom khusus untuk file ekspor (CSV/Excel/PDF/JPG)
//   jika tidak diberikan, memakai data & columns yang sama dengan tampilan.
export function ExportMenu({ data, columns, title, filename, exportData, exportCols }) {
  const [open, setOpen] = useState(false);
  // Ekspor WhatsApp yang datanya banyak dipecah jadi beberapa bagian: { bagian:[{teks,dari,sampai,jumlah}], terkirim:[idx], info }
  const [waBagian, setWaBagian] = useState(null);
  const ref = useRef(null);
  const menuStyle = useClampedMenuPosition(open, ref, 210);
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);
  // `exportData` boleh berupa FUNGSI → dibangun hanya saat tombol ekspor benar-benar
  // diklik. Sebelumnya pemanggil membangun seluruh array ekspor di SETIAP render
  // (ribuan baris disalin/diformat tiap ketukan di kolom pencarian) walau menu tidak dibuka.
  const eCols = exportCols || columns;
  const ambilData = () => (typeof exportData === "function" ? exportData() : (exportData || data));
  return (
    <div ref={ref} style={{ position:"relative", display:"inline-block" }}>
      <Btn variant="secondary" size="sm" icon={Icon.upload} onClick={() => setOpen(!open)}>Ekspor</Btn>
      {open && menuStyle && (
        <div style={{ ...menuStyle, background:T.white, border:`1px solid ${T.gray200}`,
          borderRadius:12, boxShadow:"0 8px 24px rgba(0,0,0,.12)", zIndex:200, overflow:"hidden" }}>
          {[
            { label:"CSV", icon:Icon.rekap, action: () => { exportCSV(ambilData(), eCols, filename); setOpen(false); } },
            { label:"Excel (.xlsx)", icon:Icon.checkCircle, action: () => { exportExcel(ambilData(), eCols, title, filename); setOpen(false); } },
            { label:"HTML", icon:Icon.globe, action: () => { exportHTML(ambilData(), eCols, title, filename); setOpen(false); } },
            { label:"JSON", icon:Icon.kontrol, action: () => { exportJSON(ambilData(), filename); setOpen(false); } },
            { label:"PDF Landscape", icon:Icon.file, action: () => { exportPDF(ambilData(), eCols, title, filename); setOpen(false); } },
            { label:"JPG", icon:Icon.image, action: () => { exportJPG(ambilData(), eCols, title, filename); setOpen(false); } },
            { label:"WhatsApp (teks)", icon:Icon.note, action: () => { { const dt = ambilData(); exportWhatsApp(dt, eCols, title, (bagian) => setWaBagian({ bagian, dt, terkirim: [], info: "", ukuran: getWaUkuran() })); } setOpen(false); } },
          ].map((opt, i, arr) => (
            <button key={i} onClick={opt.action}
              style={{ display:"flex", alignItems:"center", gap:8, width:"100%", padding:"10px 16px", textAlign:"left", border:"none",
                background:"none", cursor:"pointer", fontSize:13, fontFamily:"inherit", color:T.gray800,
                borderBottom: i<arr.length-1 ? `1px solid ${T.gray100}` : "none" }}
              onMouseEnter={e => e.currentTarget.style.background=T.gray50}
              onMouseLeave={e => e.currentTarget.style.background="none"}>
              <opt.icon size={15} strokeWidth={2} /> {opt.label}
            </button>
          ))}
        </div>
      )}
      {waBagian && (
        <Modal title={<><Icon.note size={16} style={{verticalAlign:"-3px", marginRight:6}}/>Kirim via WhatsApp</>} onClose={()=>setWaBagian(null)}>
          <div style={{ fontSize:13, color:T.gray800, marginBottom:10, lineHeight:1.6 }}>
            Teks dibagi jadi <b>{waBagian.bagian.length} bagian</b> supaya muat di WhatsApp
            dan tidak ada data yang terpotong. Kirim satu per satu, berurutan.
            Setiap bagian harus berakhir dengan tulisan <b>✔ akhir bagian …</b> — kalau tidak ada, bagian itu terpotong, kirim ulang.
          </div>
          <div style={{ fontSize:12, color:T.gray800, marginBottom:10, lineHeight:1.6 }}>
            Ukuran per bagian (byte): {WA_UKURAN_PILIHAN.map(u => (
              <button key={u} onClick={() => {
                  setWaUkuran(u);
                  setWaBagian(p => p && ({ ...p, ukuran: u, terkirim: [], info: "", bagian: buildWhatsAppParts(p.dt, eCols, title, u) }));
                }}
                style={{ marginLeft:6, padding:"3px 9px", borderRadius:14, fontSize:12, fontFamily:"inherit", cursor:"pointer",
                  border:`1px solid ${waBagian.ukuran === u ? T.green : T.gray200}`, background: waBagian.ukuran === u ? T.green : T.white,
                  color: waBagian.ukuran === u ? T.white : T.gray800 }}>{u.toLocaleString("id-ID")}</button>
            ))}
            <div style={{ color:T.gray600, marginTop:4 }}>Makin besar = makin sedikit bagian. Kalau ada bagian tanpa tulisan ✔, pilih ukuran lebih kecil.</div>
          </div>
          {waBagian.bagian.length > WA_BANYAK_BAGIAN && (
            <div style={{ fontSize:12, color:T.red, background:T.gray50, border:`1px solid ${T.gray200}`, borderRadius:10, padding:"8px 10px", marginBottom:10, lineHeight:1.6 }}>
              Ini {waBagian.bagian.length} bagian — terlalu banyak untuk dikirim lewat teks. Lebih baik pakai
              filter (bulan/rute) supaya datanya lebih sedikit, atau ekspor <b>Excel / PDF</b> lalu bagikan filenya.
            </div>
          )}
          <div style={{ fontSize:12, color:T.gray600, marginBottom:10, lineHeight:1.6 }}>
            <b>Kirim</b> = lembar bagikan HP — teks yang lewat jalur ini terpotong di 4.096 byte. <b>Salin</b> = salin teks lalu
            tempel sendiri di chat WhatsApp — tidak kena batas itu, jadi cocok untuk ukuran bagian besar.
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:12 }}>
            {waBagian.bagian.map((b, i) => (
              <div key={i} style={{ display:"flex", gap:6 }}>
                <Btn variant={waBagian.terkirim.includes(i) ? "secondary" : "primary"} style={{ flex:1, justifyContent:"center" }}
                  onClick={async () => {
                    try {
                      const hasil = await shareTextWhatsApp(b.teks, title);
                      setWaBagian(p => p && ({ ...p, terkirim: p.terkirim.includes(i) ? p.terkirim : [...p.terkirim, i],
                        info: hasil === "clipboard" ? `Bagian ${i + 1} sudah DISALIN — tempel (paste) di chat WhatsApp yang terbuka.` : "" }));
                    } catch (e) {
                      if (!/cancel|dismiss/i.test(String(e?.message || e))) alert("Gagal membagikan: " + (e?.message || e));
                    }
                  }}>
                  {waBagian.terkirim.includes(i) ? <Icon.check size={12} strokeWidth={2.4} style={{ verticalAlign: "-2px", marginRight: 3 }} /> : null}Kirim {i + 1}/{waBagian.bagian.length} — no. {b.dari}–{b.sampai}{b.byte > WA_AMAN_KIRIM ? <Icon.warning size={12} strokeWidth={2.2} style={{ verticalAlign: "-2px", marginLeft: 4 }} /> : null}
                </Btn>
                <Btn variant="secondary" onClick={async () => {
                    const ok = await salinTeks(b.teks);
                    setWaBagian(p => p && ({ ...p, terkirim: ok && !p.terkirim.includes(i) ? [...p.terkirim, i] : p.terkirim,
                      info: ok ? `Bagian ${i + 1}/${p.bagian.length} DISALIN (${b.byte.toLocaleString("id-ID")} byte) — buka WhatsApp, tempel, kirim.` : "Gagal menyalin — izinkan akses clipboard." }));
                  }}>Salin</Btn>
              </div>
            ))}
          </div>
          {waBagian.info && <div style={{ fontSize:12, color:T.green, marginBottom:10 }}>{waBagian.info}</div>}
          <div style={{ display:"flex", justifyContent:"flex-end" }}>
            <Btn variant="secondary" onClick={()=>setWaBagian(null)}>Tutup</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
