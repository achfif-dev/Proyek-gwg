import React, { useMemo, useState } from "react";
import { fmt, fmtRp, tglLokal } from "../../lib/format";
import { hitungHppPeriode } from "../../lib/neracaHelpers";
import { T } from "../../theme/tokens";

const BULAN = ["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"];
const WARNA = [T.teal, "#E8743B", "#3BA272", "#E3B505", T.purple, T.blue, T.gray400];
const CSS = `
.da-filter{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}
.da-toggle{display:none}
.da-hp{display:none}
.da-chip{border:1px solid ${T.gray200};background:${T.white};color:${T.gray600};border-radius:6px;padding:6px 10px;font:600 12px inherit;font-family:inherit;cursor:pointer}
.da-chip[aria-pressed="true"]{background:${T.green};border-color:${T.green};color:#fff}
.da-layout{display:grid;grid-template-columns:220px minmax(0,1fr);gap:12px;margin:12px 0 16px}
.da-kpi{display:grid;gap:12px;align-content:stretch}
.da-charts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.da-card{background:${T.white};border:1px solid ${T.gray200};border-radius:10px;padding:14px;min-width:0}
@media (max-width:900px){.da-layout{grid-template-columns:minmax(0,1fr)}.da-kpi{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){.da-charts{grid-template-columns:minmax(0,1fr)}.da-chip{min-height:36px}
.da-toggle{display:flex;width:100%;min-height:40px;justify-content:space-between;align-items:center;gap:8px;background:none;border:0;padding:0;font-family:inherit;font-size:13px;font-weight:700;color:${T.gray800};text-align:left;cursor:pointer}
.da-filter{padding-top:6px;padding-bottom:6px}
.da-filter[data-buka="true"]{padding-bottom:14px}
.da-filter[data-buka="false"] > :not(.da-toggle){display:none !important}
.da-hp{display:block}
.da-kontrol .da-lebar{display:none}
.da-kontrol th,.da-kontrol td{padding:8px 5px !important}}
`;

const ringkas = (n) => n >= 1e9 ? `${+(n/1e9).toFixed(1)} M` : n >= 1e6 ? `${+(n/1e6).toFixed(1)} jt` : n >= 1e3 ? `${Math.round(n/1e3)} rb` : String(Math.round(n));

function Judul({ children }) {
  return <div style={{ fontSize:13, fontWeight:700, color:T.gray800, marginBottom:10 }}>{children}</div>;
}

function Tren({ data, aktif }) {
  const uid = React.useId().replace(/:/g, "");
  const [sorot, setSorot] = useState(null);
  const akhir = data.reduce((a,v,i) => v > 0 ? i : a, 0);
  const i = sorot ?? aktif ?? akhir;
  const max = Math.max(...data, 1) * 1.1;
  const x = (n) => 34 + n * (276/11), y = (v) => 150 - (v/max) * 136;
  // Kontrol horizontal: kurva halus tanpa melewati nilai asli
  const garis = data.map((v,n) => n === 0 ? `M${x(0)},${y(v)}`
    : `C${x(n-.5)},${y(data[n-1])} ${x(n-.5)},${y(v)} ${x(n)},${y(v)}`).join(" ");
  const beda = i > 0 && data[i-1] > 0 ? (data[i]-data[i-1]) / data[i-1] * 100 : null;
  return (
    <div>
      <div aria-live="polite" style={{ display:"flex", alignItems:"baseline", gap:8, flexWrap:"wrap", marginBottom:6 }}>
        <b style={{ fontSize:22, color:T.gray800, fontVariantNumeric:"tabular-nums" }}>{fmtRp(data[i])}</b>
        <span style={{ fontSize:12, color:T.gray600 }}>{BULAN[i]}</span>
        {beda !== null && <span style={{ fontSize:11, fontWeight:700, color:beda >= 0 ? "#047857" : T.red }}>{beda >= 0 ? "▲" : "▼"} {Math.abs(beda).toFixed(1)}%</span>}
      </div>
      <svg viewBox="0 0 320 172" width="100%" role="img" onPointerLeave={()=>setSorot(null)}
        aria-label={"Pendapatan per bulan: " + data.map((v,n)=>`${BULAN[n]} ${fmtRp(v)}`).join(", ")}>
        <defs><linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor:T.green, stopOpacity:.28 }} />
          <stop offset="1" style={{ stopColor:T.green, stopOpacity:0 }} />
        </linearGradient></defs>
        {[0, .5, 1].map(f => { const v = Math.max(...data, 1)*f; return <g key={f}>
          <line x1="34" x2="310" y1={y(v)} y2={y(v)} stroke={T.gray200} strokeDasharray={f ? "2 4" : undefined} />
          <text x="28" y={y(v)+3} textAnchor="end" fontSize="9" fill={T.gray400}>{ringkas(v)}</text>
        </g>; })}
        <path d={`${garis} L${x(11)},150 L${x(0)},150 Z`} fill={`url(#${uid})`} />
        <path d={garis} fill="none" stroke={T.green} strokeWidth="2.5" strokeLinecap="round" />
        <line x1={x(i)} x2={x(i)} y1="10" y2="150" stroke={T.green} strokeOpacity=".35" />
        <circle cx={x(i)} cy={y(data[i])} r="5" fill="#fff" stroke={T.green} strokeWidth="2.5" />
        {data.map((v,n) => <g key={n} onPointerEnter={()=>setSorot(n)} onPointerDown={()=>setSorot(n)}>
          <rect x={x(n)-12.5} y="0" width="25" height="172" fill="transparent" />
          <text x={x(n)} y="166" textAnchor="middle" fontSize="8.5" fontWeight={n===i?700:400} fill={n===i?T.gray800:T.gray400}>{BULAN[n]}</text>
        </g>)}
      </svg>
    </div>
  );
}

function Batang({ data, color }) {
  if (!data.length) return <div style={{ fontSize:12, color:T.gray400 }}>Belum ada penjualan pada filter ini</div>;
  const max = Math.max(...data.map(d=>d.nilai), 1);
  const total = data.reduce((s,d)=>s+d.nilai, 0) || 1;
  // Persentase hanya bermakna bila semua item tampil (bukan daftar teratas)
  const porsi = data.length < 8;
  return data.map(d => (
    <div key={d.id} style={{ marginBottom:12, fontSize:12 }}>
      <div style={{ display:"flex", gap:8, alignItems:"baseline", marginBottom:5 }}>
        <span title={d.nama} style={{ flex:1, minWidth:0, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", color:T.gray600 }}>{d.nama}</span>
        <b style={{ color:T.gray800, fontVariantNumeric:"tabular-nums" }}>{fmtRp(d.nilai)}</b>
        {porsi && <span style={{ fontSize:11, color:T.gray400, minWidth:30, textAlign:"right" }}>{Math.round(d.nilai/total*100)}%</span>}
      </div>
      <div style={{ height:8, background:T.gray100, borderRadius:99 }}>
        <div style={{ width:`${Math.max(d.nilai/max*100, 0)}%`, height:"100%", borderRadius:99, backgroundColor:color, backgroundImage:"linear-gradient(90deg,rgba(255,255,255,.45),rgba(255,255,255,0))", transition:"width .35s ease" }} />
      </div>
    </div>
  ));
}

function Donat({ data }) {
  const [sorot, setSorot] = useState(null);
  const total = data.reduce((s,d)=>s+d.nilai, 0);
  if (!total) return <div style={{ fontSize:12, color:T.gray400 }}>Belum ada penjualan pada filter ini</div>;
  const pilih = data.find(d => d.id === sorot);
  const celah = data.length > 1 ? .8 : 0;
  let awal = 0;
  return (
    <div style={{ display:"flex", gap:18, alignItems:"center", flexWrap:"wrap" }}>
      <svg viewBox="0 0 42 42" width="160" height="160" aria-hidden="true">
        {data.map((d,i) => {
          const p = d.nilai/total*100, offset = 25 - awal; awal += p;
          const isi = Math.max(p - celah, .1);
          return <circle key={d.id} cx="21" cy="21" r="15.9155" fill="none" stroke={WARNA[i%WARNA.length]} strokeWidth={d.id===sorot?6.5:5} strokeDasharray={`${isi} ${100-isi}`} strokeDashoffset={offset} onPointerEnter={()=>setSorot(d.id)} onPointerLeave={()=>setSorot(null)} />;
        })}
        <text x="21" y="21" textAnchor="middle" fontSize="5" fontWeight="800" fill={T.gray800}>{ringkas(pilih ? pilih.nilai : total)}</text>
        <text x="21" y="26" textAnchor="middle" fontSize="2.8" fill={T.gray400}>{pilih ? `${(pilih.nilai/total*100).toFixed(1)}%` : "Total"}</text>
      </svg>
      <div style={{ fontSize:12, flex:1, minWidth:130 }}>
        {data.map((d,i) => <div key={d.id} onPointerEnter={()=>setSorot(d.id)} onPointerLeave={()=>setSorot(null)} style={{ display:"flex", gap:8, alignItems:"center", padding:"4px 6px", borderRadius:6, background:d.id===sorot?T.gray50:"transparent" }}>
          <span style={{ width:8, height:8, borderRadius:99, background:WARNA[i%WARNA.length] }} />
          <span style={{ flex:1, color:T.gray600 }}>{d.nama}</span><b>{(d.nilai/total*100).toFixed(1)}%</b>
        </div>)}
      </div>
    </div>
  );
}

// Enam besar + "Lainnya" supaya warna donat tetap terbaca
const kelompok = (arr) => arr.length <= 7 ? arr : [...arr.slice(0,6), { id:"lain", nama:"Lainnya", nilai:arr.slice(6).reduce((s,d)=>s+d.nilai,0) }];

export function DashboardAnalitik({ db, analytics, salesWilayahIds, dataStillSyncing, labaTotal }) {
  const [tahun, setTahun] = useState("");
  const [bulan, setBulan] = useState("");
  const [wilayah, setWilayah] = useState("");
  const [rute, setRute] = useState("");
  const [buka, setBuka] = useState(false); // hanya berpengaruh di layar HP
  const restricted = Array.isArray(salesWilayahIds);
  const boleh = (id) => !restricted || salesWilayahIds.includes(id);

  // Kontrol (sudah tanpa status menunggu/ditolak) + penjualan luar rute, dibatasi wilayah Sales
  const semua = useMemo(() => [
    ...analytics.kontrol.map(k => ({ ...k, _luar:false })),
    ...analytics.penjualanLuar.map(k => ({ ...k, _luar:true })),
  ].filter(k => boleh(k.wilayahId)), [analytics, salesWilayahIds]);

  const lokasi = semua.filter(k => (!wilayah || k.wilayahId === wilayah) && (!rute || k.ruteId === rute));
  const daftarTahun = [...new Set(semua.map(k => k.tanggal?.slice(0,4)).filter(Boolean))].sort();
  const rows = lokasi.filter(k => (!tahun || k.tanggal?.startsWith(tahun)) && (!bulan || k.tanggal?.slice(5,7) === bulan));
  const tahunTren = tahun || daftarTahun[daftarTahun.length-1] || "";

  const jumlah = (arr) => arr.reduce((s,k)=>s+(k.totalRev||0), 0);
  const total = jumlah(rows);
  // Sekali sisir untuk 12 bulan (dulu 12 kali menyisir seluruh kontrol).
  const perBulan = new Map();
  for (const k of lokasi) {
    const b = k.tanggal?.slice(0, 7);
    let a = perBulan.get(b); if (!a) perBulan.set(b, a = []);
    a.push(k);
  }
  const tren = BULAN.map((_,i) => jumlah(perBulan.get(`${tahunTren}-${String(i+1).padStart(2,"0")}`) || []));

  // Pembanding: hanya saat bulan + tahun dipilih dan bulan sebelumnya ada datanya
  let lalu = null;
  if (tahun && bulan) {
    const d = new Date(Number(tahun), Number(bulan)-2, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
    // Bulan berjalan dibandingkan dengan rentang tanggal yang sama di bulan lalu
    const berjalan = `${tahun}-${bulan}` === tglLokal().slice(0,7);
    const batas = berjalan ? rows.reduce((m,k) => Math.max(m, Number(k.tanggal.slice(8,10))), 0) : 31;
    const r = lokasi.filter(k => k.tanggal?.startsWith(key) && Number(k.tanggal.slice(8,10)) <= batas);
    const n = r.filter(k => k.totalTerjual > 0).length;
    if (n) lalu = { total:jumlah(r), n, rata:jumlah(r)/n, label:BULAN[d.getMonth()] + (berjalan ? ` tgl 1–${batas}` : "") };
  }
  const delta = (kini, dulu) => (lalu && dulu) ? `${kini>=dulu?"▲":"▼"} ${Math.abs((kini-dulu)/dulu*100).toFixed(1)}% dari ${lalu.label}` : null;

  // Laba: tanpa filter pakai Laba Bersih resmi; dengan filter hanya laba kotor (biaya tidak bisa dibagi per filter)
  const difilter = !!(tahun || bulan || wilayah || rute || restricted);
  const laba = !difilter ? labaTotal : analytics.metodeHppGlobal === "otomatis"
    ? total - hitungHppPeriode({ rows:rows.filter(k=>!k._luar), luarRows:rows.filter(k=>k._luar) }, db.produk||[], { bonus: !!db.bagiHasilConfig?.bonusMasukHpp }).totalHpp
    : total * analytics.marginPctGlobal / 100;

  const laku = rows.filter(k => k.totalTerjual > 0);
  const perProduk = analytics.produkStats.map(p => ({ id:p.id, nama:p.nama, nilai:rows.reduce((s,k)=>s+(k[`terjual_${p.id}`]||0)*(p.harga||0), 0) }))
    .filter(p=>p.nilai>0).sort((a,b)=>b.nilai-a.nilai).slice(0,8);
  const grup = (idKey, namaKey, src) => {
    const m = new Map();
    src.forEach(k => {
      if (!k[idKey] || !k.totalRev) return;
      const c = m.get(k[idKey]) || { id:k[idKey], nama:k[namaKey] || "?", nilai:0 };
      c.nilai += k.totalRev; m.set(k[idKey], c);
    });
    return [...m.values()].sort((a,b)=>b.nilai-a.nilai);
  };
  const perToko = grup("tokoId", "tokoNama", rows.filter(k=>!k._luar)).slice(0,8);
  const perWilayah = kelompok(grup("wilayahId", "wilayahNama", rows));

  const kpi = [
    { label:"Total Penjualan", nilai:fmtRp(total), sub:delta(total, lalu?.total), bg:T.blueLt, c:T.blue },
    !restricted && { label: difilter ? (analytics.metodeHppGlobal === "otomatis" ? "Laba Kotor (estimasi)" : `Margin ${analytics.marginPctGlobal}% (asumsi)`) : `Laba Bersih ${tglLokal().slice(0,4)} (estimasi)`, nilai:fmtRp(laba), bg:T.greenLt, c:T.green },
    { label:"Total Transaksi", nilai:fmt(laku.length), sub:delta(laku.length, lalu?.n), bg:T.orangeLt, c:T.orange },
    { label:"Rata-rata per Transaksi", nilai:fmtRp(laku.length ? Math.round(total/laku.length) : 0), sub:delta(laku.length ? total/laku.length : 0, lalu?.rata), bg:T.redLt, c:T.red },
  ].filter(Boolean);

  const wilayahOpsi = (db.wilayah||[]).filter(w => boleh(w.id));
  const ruteOpsi = (db.rute||[]).filter(r => boleh(r.wilayahId) && (!wilayah || r.wilayahId === wilayah));
  const chip = (aktif, onClick, teks) => <button type="button" key={teks} className="da-chip" aria-pressed={aktif} onClick={onClick}>{teks}</button>;
  const pilih = (label, value, onChange, opsi) => (
    <label style={{ fontSize:11, fontWeight:700, color:T.gray600, display:"grid", gap:4 }}>{label}
      <select className="da-chip" value={value} onChange={e=>onChange(e.target.value)}>
        <option value="">Semua</option>{opsi.map(o => <option key={o.id} value={o.id}>{o.nama}</option>)}
      </select>
    </label>
  );

  // Ditampilkan di tombol saat filter tertutup, supaya filter aktif tidak terlupa
  const ringkasan = [tahun || "Semua tahun", bulan && BULAN[Number(bulan)-1],
    wilayahOpsi.find(w=>w.id===wilayah)?.nama, ruteOpsi.find(r=>r.id===rute)?.nama].filter(Boolean).join(", ");

  return (
    <div>
      <style>{CSS}</style>
      <div className="da-card da-filter" data-buka={buka}>
        <button type="button" className="da-toggle" aria-expanded={buka} onClick={()=>setBuka(!buka)}>
          <span>Filter: {ringkasan}</span><span aria-hidden="true">{buka ? "▲" : "▼"}</span>
        </button>
        <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>
          {chip(!tahun, ()=>setTahun(""), "Semua tahun")}
          {daftarTahun.map(t => chip(tahun===t, ()=>setTahun(t), t))}
        </div>
        <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>
          {BULAN.map((b,i) => { const v = String(i+1).padStart(2,"0"); return chip(bulan===v, ()=>setBulan(bulan===v?"":v), b); })}
        </div>
        {pilih("Wilayah", wilayah, v=>{ setWilayah(v); setRute(""); }, wilayahOpsi)}
        {pilih("Rute", rute, setRute, ruteOpsi)}
      </div>
      {dataStillSyncing && <div style={{ fontSize:12, color:T.gold, fontWeight:700, marginTop:8 }}>Data masih disinkronkan, angka bisa bertambah.</div>}
      <div className="da-layout">
        <div className="da-kpi">
          {kpi.map(k => <div key={k.label} style={{ background:k.bg, borderRadius:10, padding:14, borderLeft:`4px solid ${k.c}`, containerType:"inline-size", minWidth:0 }}>
            <div style={{ fontSize:12, color:T.gray600, fontWeight:600 }}>{k.label}</div>
            <div style={{ fontSize:"clamp(13px, 11cqw, 20px)", whiteSpace:"nowrap", fontWeight:800, color:T.gray800, margin:"4px 0" }}>{k.nilai}</div>
            {k.sub && <div style={{ fontSize:11, color:k.sub.startsWith("▲")?T.green:T.red }}>{k.sub}</div>}
          </div>)}
        </div>
        <div className="da-charts">
          <div className="da-card"><Judul>Tren Pendapatan Bulanan {tahunTren}</Judul><Tren data={tren} aktif={bulan ? Number(bulan) - 1 : null} /></div>
          <div className="da-card"><Judul>Penjualan per Produk</Judul><Batang data={perProduk} color={T.teal} /></div>
          <div className="da-card"><Judul>8 Toko Teratas</Judul><Batang data={perToko} color={T.purple} /></div>
          <div className="da-card"><Judul>Penjualan per Wilayah</Judul><Donat data={perWilayah} /></div>
        </div>
      </div>
    </div>
  );
}
