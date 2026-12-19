import React, { useState } from "react";
import { Modal, Btn, Input, Badge } from "../../components/ui";
import { firebaseDB } from "../../firebase/init";
import { T } from "../../theme/tokens";
import { susunLisensi, perpanjangSampai, tanggalKeInput, inputKeAkhirHari, TENGGANG_BAWAAN } from "../../lib/lisensi";

const LABEL = {
  "tidak-diatur": ["Belum diatur (bebas)", T.gray600],
  aktif: ["Aktif", T.green],
  segera: ["Segera berakhir", T.orange],
  tenggang: ["Masa tenggang", T.orange],
  berakhir: ["Berakhir (baca-saja)", T.red],
  nonaktif: ["Dinonaktifkan (baca-saja)", T.red],
};

// Panel saklar lisensi. Hanya dirender untuk Super Admin (lihat App.jsx), dan ditulis ke
// gwg_data/_license yang di Firebase Rules hanya boleh ditulis email Super Admin.
export function PanelLisensi({ lisensi, onClose }) {
  const d = lisensi?.data || {};
  const [tanggal, setTanggal] = useState(tanggalKeInput(d.aktifSampai));
  const [tenggang, setTenggang] = useState(String(d.tenggangHari ?? TENGGANG_BAWAAN));
  const [pesan, setPesan] = useState(d.pesan || "");
  const [proses, setProses] = useState(false);
  const [info, setInfo] = useState(null); // { ok, teks }

  const simpan = async (status, aktifSampai) => {
    if (!firebaseDB) { setInfo({ ok: false, teks: "Firebase belum siap." }); return; }
    setProses(true); setInfo(null);
    try {
      const { db, ref, set } = firebaseDB;
      await set(ref(db, "gwg_data/_license"), susunLisensi({ status, aktifSampai, tenggangHari: tenggang, pesan }));
      setInfo({ ok: true, teks: status === "nonaktif" ? "Layanan dinonaktifkan: server mulai menolak tulis data." : "Tersimpan." });
    } catch (e) {
      setInfo({ ok: false, teks: `Gagal menyimpan: ${e?.code || e?.message || e}. Pastikan Rules v32 (database_rules_v32_lisensi.json) sudah dipublikasikan di project ini.` });
    } finally { setProses(false); }
  };

  const tambah = (hari) => {
    const baru = perpanjangSampai(d.aktifSampai, hari);
    setTanggal(tanggalKeInput(baru));
    simpan("aktif", baru);
  };
  const simpanTanggal = () => simpan("aktif", inputKeAkhirHari(tanggal));
  const [teksStatus, warna] = LABEL[lisensi?.kode] || LABEL["tidak-diatur"];

  return (
    <Modal title="Lisensi Klien (Super Admin)" onClose={onClose} width={460}>
      <div style={{ marginBottom: 14, fontSize: 13, color: T.gray800 }}>
        Status: <Badge color={warna}>{teksStatus}</Badge>
        {lisensi?.aktifSampai && <div style={{ fontSize: 12, color: T.gray600, marginTop: 6 }}>Aktif sampai {new Date(lisensi.aktifSampai).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</div>}
      </div>

      <div style={{ fontSize: 12, fontWeight: 700, color: T.gray600, marginBottom: 6 }}>Perpanjang (dihitung dari yang lebih akhir: hari ini atau akhir langganan)</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        <Btn size="sm" disabled={proses} onClick={() => tambah(30)}>+30 hari</Btn>
        <Btn size="sm" disabled={proses} onClick={() => tambah(90)}>+90 hari</Btn>
        <Btn size="sm" disabled={proses} onClick={() => tambah(365)}>+1 tahun</Btn>
      </div>

      <Input label="Aktif sampai (tanggal)" type="date" value={tanggal} onChange={setTanggal} hint="Kosongkan lalu simpan = tanpa batas waktu." />
      <Input label="Masa tenggang (hari, 0–90)" type="number" value={tenggang} onChange={setTenggang} hint="Setelah tanggal di atas, klien masih bisa menulis selama masa tenggang, lalu jadi baca-saja." />
      <Input label="Pesan di banner (opsional)" type="textarea" value={pesan} onChange={setPesan} placeholder="Mis. Perpanjang via WhatsApp 08xx-xxxx-xxxx" />

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
        <Btn disabled={proses} onClick={simpanTanggal}>{proses ? "Menyimpan…" : "Simpan"}</Btn>
        <Btn variant="danger" disabled={proses} onClick={() => { if (window.confirm("Nonaktifkan sekarang? Semua pengguna klien (kecuali Anda) langsung jadi baca-saja.")) simpan("nonaktif", inputKeAkhirHari(tanggal)); }}>Nonaktifkan sekarang</Btn>
        <Btn variant="secondary" disabled={proses} onClick={() => simpan("aktif", inputKeAkhirHari(tanggal))}>Aktifkan kembali</Btn>
      </div>

      {info && <div style={{ marginTop: 12, fontSize: 12, color: info.ok ? T.green : T.red }}>{info.teks}</div>}
      <div style={{ marginTop: 14, fontSize: 11, color: T.gray400, lineHeight: 1.6 }}>
        Penegakan ada di Firebase Rules (waktu server), bukan di layar ini. Data klien tetap bisa dibaca dan diekspor saat baca-saja. Akun Super Admin tidak pernah diblokir.
      </div>
    </Modal>
  );
}
