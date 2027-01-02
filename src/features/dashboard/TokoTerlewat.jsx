import React from "react";
import { Badge, Card } from "../../components/ui";
import { hitungTokoTerlewat } from "../../lib/tokoTerlewat";
import { hariIniLokal, tambahHari } from "../../lib/analitikToko";
import { T } from "../../theme/tokens";
import { Icon } from "../../theme/icons.jsx";

const HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export function labelHari(tgl, hariIni) {
  if (tgl === hariIni) return "Hari ini";
  if (tgl === tambahHari(hariIni, -1)) return "Kemarin";
  const d = new Date(+tgl.slice(0, 4), +tgl.slice(5, 7) - 1, +tgl.slice(8, 10));
  return `${HARI[d.getDay()]}, ${+tgl.slice(8, 10)} ${BULAN[+tgl.slice(5, 7) - 1]}`;
}

const labelTgl = (tgl) => `${+tgl.slice(8, 10)} ${BULAN[+tgl.slice(5, 7) - 1]} ${tgl.slice(0, 4)}`;

// Hook bersama: dipakai kartu Dashboard dan banner di App. Hanya untuk Admin/Manajer.
// Banner (App) dan kartu (Dashboard) meminta hitungan yang sama: hitung sekali.
let simpanan = null;
function hitungSekali(toko, kontrol, rute, hariIni) {
  const s = simpanan;
  if (!s || s.toko !== toko || s.kontrol !== kontrol || s.rute !== rute || s.hariIni !== hariIni) {
    simpanan = { toko, kontrol, rute, hariIni, hasil: hitungTokoTerlewat({ toko, kontrol, rute, hariIni }) };
  }
  return simpanan.hasil;
}

export function useTokoTerlewat(db, aktif) {
  return React.useMemo(() => {
    if (!aktif) return { grup: [], totalLalu: 0, totalHariIni: 0 };
    return hitungSekali(db.toko, db.kontrol, db.rute, hariIniLokal());
  }, [aktif, db.toko, db.kontrol, db.rute]);
}

function TokoTerlewatImpl({ db, hasil, dataStillSyncing }) {
  const [semua, setSemua] = React.useState(false);
  const hariIni = hariIniLokal();
  const namaRute = React.useMemo(() => new Map((db.rute || []).map((r) => [r.id, r.nama])), [db.rute]);
  const namaWil = React.useMemo(() => new Map((db.wilayah || []).map((w) => [w.id, w.nama])), [db.wilayah]);
  const namaSales = React.useCallback((email) => {
    const p = (db.pengguna || []).find((u) => u.email && u.email.toLowerCase() === email);
    return p?.nama || email;
  }, [db.pengguna]);

  const { grup, totalLalu, totalHariIni } = hasil;
  if (grup.length === 0 && !dataStillSyncing) return null; // tidak ada yang terlewat: kartu tidak perlu muncul
  const tampil = semua ? grup : grup.slice(0, 4);

  return (
    <Card style={{ marginBottom: 16, border: totalLalu ? `1.5px solid ${T.red}` : undefined }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: T.gray800, marginBottom: 4, display: "flex", alignItems: "center", gap: 6 }}>
        <Icon.warning size={16} strokeWidth={2} style={{ display: "inline", verticalAlign: "-3px" }} />
        <span style={{ flex: 1 }}>Toko Terlewat di Rute</span>
        {totalLalu > 0 && <Badge color={T.red}>{totalLalu} sudah lewat</Badge>}
        {totalHariIni > 0 && <Badge color={T.orange}>{totalHariIni} hari ini</Badge>}
      </div>
      <div style={{ fontSize: 11, color: T.gray400, marginBottom: 10, lineHeight: 1.5 }}>
        Rute yang sudah dikerjakan sales, tetapi masih ada toko yang belum dikontrol di siklus berjalan. Toko yang sudah dikontrol lebih awal di siklus ini (di rute mana pun) tidak dihitung. Hilang otomatis setelah ada kontrol untuk toko itu, termasuk status Toko Tutup.
      </div>
      {grup.length === 0 && <div style={{ fontSize: 12, color: T.gray400 }}>Data kontrol masih disinkronkan…</div>}
      {tampil.map((g) => (
        <div key={`${g.tanggal}|${g.ruteId}`} style={{ borderTop: `1px solid ${T.gray100}`, padding: "9px 0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
            <Badge color={g.hariIni ? T.orange : T.red}>{labelHari(g.tanggal, hariIni)}{g.hariIni ? " · belum selesai" : ""}</Badge>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: T.gray800 }}>{[namaWil.get(g.wilayahId), namaRute.get(g.ruteId)].filter(Boolean).join(" · ") || g.ruteId}</span>
          </div>
          <div style={{ fontSize: 11, color: T.gray600, marginBottom: 4 }}>
            {g.sales.length ? `Dikerjakan oleh ${g.sales.map(namaSales).join(", ")}` : "Pengerja tidak tercatat"} · {g.terkontrol} dari {g.sisaSiklus} toko yang tersisa di siklus dikontrol, {g.toko.length} terlewat
          </div>
          <div aria-hidden="true" style={{ height: 6, borderRadius: 99, background: T.gray100, marginBottom: 10 }}>
            <div style={{ width: `${g.sisaSiklus ? g.terkontrol / g.sisaSiklus * 100 : 0}%`, height: "100%", borderRadius: 99, background: g.hariIni ? T.orange : T.red }} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 8 }}>
            {g.toko.map((t) => (
              <div key={t.tokoId} style={{ background: T.gray50, border: `1px solid ${T.gray200}`, borderRadius: 10, padding: "8px 10px", minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: T.gray800, overflowWrap: "anywhere" }}>{t.nama}</div>
                <div style={{ fontSize: 11, color: T.gray400, marginTop: 2 }}>{t.terakhir ? `Kontrol terakhir ${labelTgl(t.terakhir)}` : "Belum pernah dikontrol"}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
      {grup.length > 4 && (
        <button onClick={() => setSemua((v) => !v)} style={{ border: "none", background: "none", padding: "6px 0 0", fontSize: 12, fontWeight: 700, color: T.green, cursor: "pointer", fontFamily: "inherit" }}>
          {semua ? "Tampilkan lebih sedikit" : `Tampilkan semua (${grup.length} rute)`}
        </button>
      )}
    </Card>
  );
}
export const TokoTerlewat = React.memo(TokoTerlewatImpl);
