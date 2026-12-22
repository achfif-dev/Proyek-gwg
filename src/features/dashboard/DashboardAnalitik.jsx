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

function Tren({ data }) {
  const max = Math.max(...data, 1);
  const x = (i) => 40 + i * (266/11), y = (v) => 156 - (v/max) * 132;
  // Angka hanya di titik tertinggi, terendah, dan terakhir yang berisi, supaya terbaca di HP
  const isi = data.filter(v => v > 0);
  const tanda = new Set(isi.length ? [data.indexOf(Math.max(...isi)), data.indexOf(Math.min(...isi)), data.lastIndexOf(isi[isi.length-1])] : []);
  return (
    <svg viewBox="0 0 320 180" width="100%" role="img" aria-label={"Pendapatan per bulan: " + data.map((v,i)=>`${BULAN[i]} ${fmtRp(v)}`).join(", ")}>
      {[0, .5, 1].map(f => <g key={f}>
        <line x1="36" x2="312" y1={y(max*f)} y2={y(max*f)} stroke={T.gray100} />
        <text x="32" y={y(max*f)+3} textAnchor="end" fontSize="10" fill={T.gray400}>{ringkas(max*f)}</text>
      </g>)}
      <polyline fill="none" stroke={T.green} strokeWidth="2.5" strokeLinejoin="round" points={data.map((v,i)=>`${x(i)},${y(v)}`).join(" ")} />
      {data.map((v,i) => <g key={i}>
        <circle cx={x(i)} cy={y(v)} r="3.5" fill={T.green}><title>{`${BULAN[i]}: ${fmtRp(v)}`}</title></circle>
        {tanda.has(i) && <text x={x(i)} y={v === Math.min(...isi) && v !== Math.max(...isi) ? y(v)+16 : y(v)-8} textAnchor={i===11?"end":"middle"} fontSize="11" fontWeight="700" fill={T.gray600}>{ringkas(v)}</text>}
        <text x={x(i)} y="174" textAnchor="middle" fontSize="10" fill={T.gray400}>{BULAN[i][0]}</text>
      </g>)}
    </svg>
  );
}

function Batang({ data, color }) {
  if (!data.length) return <div style={{ fontSize:12, color:T.gray400 }}>Belum ada penjualan pada filter ini</div>;
  const max = Math.max(...data.map(d=>d.nilai), 1);
  return data.map(d => (
    <div key={d.id} style={{ display:"grid", gridTemplateColumns:"minmax(0,34%) 1fr auto", gap:8, alignItems:"center", marginBottom:7, fontSize:11 }}>
      <span title={d.nama} style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", color:T.gray600 }}>{d.nama}</span>
      <div style={{ height:11, background:T.gray100, borderRadius:3 }}>
        <div style={{ width:`${d.nilai/max*100}%`, height:"100%", background:color, borderRadius:3 }} />
      </div>
      <b style={{ color:T.gray800 }}>{fmtRp(d.nilai)}</b>
    </div>
  ));
}

function Donat({ data }) {
  const total = data.reduce((s,d)=>s+d.nilai, 0);
  if (!total) return <div style={{ fontSize:12, color:T.gray400 }}>Belum ada penjualan pada filter ini</div>;
  let awal = 0;
  return (
    <div style={{ display:"flex", gap:16, alignItems:"center", flexWrap:"wrap" }}>
      <svg viewBox="0 0 42 42" width="150" height="150" aria-hidden="true">
        {data.map((d,i) => {
          const p = d.nilai/total*100, offset = 25 - awal; awal += p;
          return <circle key={d.id} cx="21" cy="21" r="15.9155" fill="none" stroke={WARNA[i%WARNA.length]} strokeWidth="9" strokeDasharray={`${p} ${100-p}`} strokeDashoffset={offset} />;
        })}
      </svg>
      <div style={{ fontSize:11, flex:1, minWidth:120 }}>
        {data.map((d,i) => <div key={d.id} style={{ display:"flex", gap:6, alignItems:"center", marginBottom:5 }}>
          <span style={{ width:9, height:9, borderRadius:2, background:WARNA[i%WARNA.length] }} />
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
  const tren = BULAN.map((_,i) => jumlah(lokasi.filter(k => k.tanggal?.startsWith(`${tahunTren}-${String(i+1).padStart(2,"0")}`))));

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
          <div className="da-card"><Judul>Tren Pendapatan Bulanan {tahunTren}</Judul><Tren data={tren} /></div>
          <div className="da-card"><Judul>Penjualan per Produk</Judul><Batang data={perProduk} color={T.teal} /></div>
          <div className="da-card"><Judul>8 Toko Teratas</Judul><Batang data={perToko} color={T.purple} /></div>
          <div className="da-card"><Judul>Penjualan per Wilayah</Judul><Donat data={perWilayah} /></div>
        </div>
      </div>
    </div>
  );
}
