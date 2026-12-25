import { TABS, canAccessTab } from "../config/tabs";
import { T } from "../theme/tokens";

// Navigasi cepat di HP (≤640px, diatur lewat CSS .gw-bottomnav). Tab lain tetap di menu ☰.
const UTAMA = ["dashboard", "kontrol", "toko", "rekap"];

export function BottomNav({ aktif, onPilih, isAdmin, isManajer }) {
  const daftar = UTAMA.map(k => TABS.find(t => t.key === k))
    .filter(t => t && canAccessTab(t.key, { isAdmin, isManajer }));
  return (
    <nav className="gw-bottomnav" aria-label="Navigasi utama" style={{ background:T.white, borderTop:`1px solid ${T.gray200}` }}>
      {daftar.map(({ key, label, icon: Ikon }) => {
        const on = key === aktif;
        return (
          <button key={key} type="button" aria-current={on ? "page" : undefined}
            onClick={() => on ? window.scrollTo({ top:0, behavior:"smooth" }) : onPilih(key)}
            style={{ flex:1, minHeight:56, border:"none", background:"none", fontFamily:"inherit", cursor:"pointer",
              display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:2,
              fontSize:11, fontWeight:on ? 700 : 500, color:on ? T.green : T.gray600 }}>
            <span style={{ display:"flex", padding:"2px 14px", borderRadius:99, background:on ? T.greenLt : "transparent" }}>
              <Ikon size={20} strokeWidth={2} />
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}
