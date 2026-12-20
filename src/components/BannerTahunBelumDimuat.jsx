import React from "react";
import { T } from "../theme/tokens";
import { Icon } from "../theme/icons.jsx";

// Peringatan: angka di layar belum mencakup tahun yang ada di cloud tapi belum dimuat. Tanpa ini laporan
// tampil Rp 0 seolah tidak ada penjualan. `onMuat` (opsional) memuat tahun itu (kontrol + jurnal).
export function BannerTahunBelumDimuat({ tahun, onMuat, konteks = "Angka di bawah ini" }) {
  if (!tahun || tahun.length === 0) return null;
  return (
    <div style={{ display:"flex", gap:10, alignItems:"flex-start", padding:"12px 14px", background:T.orangeLt,
      border:`1.5px solid ${T.orange}55`, borderRadius:10, marginBottom:16 }}>
      <Icon.warning size={18} strokeWidth={2} color={T.orange} style={{ flexShrink:0, marginTop:1 }} />
      <div style={{ fontSize:12.5, color:T.gray700, lineHeight:1.5, flex:1 }}>
        <b style={{ color:T.orange }}>Data tahun {tahun.join(", ")} belum dimuat.</b> {konteks} <b>belum termasuk data tahun tersebut</b> —
        bukan berarti tidak ada penjualan.
        {onMuat && (
          <div style={{ marginTop:8 }}>
            <button type="button" onClick={() => tahun.forEach(onMuat)}
              style={{ background:T.orange, color:"#fff", border:"none", borderRadius:8, padding:"6px 12px", fontSize:12, fontWeight:700, cursor:"pointer" }}>
              Muat data tahun {tahun.join(", ")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
