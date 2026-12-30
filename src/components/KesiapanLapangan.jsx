import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { queueGetAll } from "../lib/offlineStore";
import { daftarAntreanFoto, langgananAntreanFoto } from "../lib/fotoKunjungan";
import { ringkasTertahan } from "../lib/kesiapanLapangan";
import { Modal } from "./ui/Primitives";

// Peringatan data tertahan + daftar periksa sebelum berangkat ke daerah tanpa sinyal.
export default function KesiapanLapangan({ cloudLoaded, masihMemuat, pendingSync }) {
  const [antre, setAntre] = useState(null); // null = belum selesai dibaca
  const [buka, setBuka] = useState(false);
  const [persisten, setPersisten] = useState(false);

  useEffect(() => {
    let batal = false;
    const baca = async () => {
      const [data, foto] = await Promise.all([queueGetAll(), daftarAntreanFoto()]);
      if (!batal) setAntre(ringkasTertahan(data, foto, Date.now()));
    };
    baca();
    const t = setInterval(baca, 30000);
    const lepas = langgananAntreanFoto(baca);
    return () => { batal = true; clearInterval(t); lepas(); };
  }, [pendingSync, buka]);

  useEffect(() => {
    if (buka) navigator.storage?.persisted?.().then(setPersisten).catch(() => {});
  }, [buka]);

  const native = Capacitor.isNativePlatform();
  const terpasang = native || navigator.standalone === true || !!window.matchMedia?.("(display-mode: standalone)").matches;
  const periksa = [
    !native && [terpasang, "Dibuka dari ikon di Layar Utama", "iPhone: buka di Safari → Bagikan → Tambah ke Layar Utama."],
    !native && [!!navigator.serviceWorker?.controller, "Aplikasi bisa dibuka tanpa sinyal", "Saat ada sinyal, tutup aplikasi lalu buka lagi."],
    [!!cloudLoaded && !masihMemuat, "Data toko & kontrol selesai dimuat", "Tunggu sampai pemuatan selesai."],
    [!!antre && antre.total === 0, antre?.total ? `Masih ${antre.data} data & ${antre.foto} foto belum terkirim` : "Tidak ada data yang tertahan", "Biarkan aplikasi terbuka saat ada sinyal."],
  ].filter(Boolean);
  const siap = periksa.every(([ok]) => ok);

  return (
    <>
      {antre?.lama && (
        <div role="alert" style={{ background: "#FEF3C7", border: "1px solid #F59E0B", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 12, color: "#92400E" }}>
          <b>{antre.data} data dan {antre.foto} foto belum terkirim, yang tertua sudah {antre.hari} hari.</b> Cari sinyal, lalu biarkan aplikasi terbuka. Jangan Keluar atau menghapus data situs.
        </div>
      )}
      <div className="gw-kesiapan-lipat">
      <div className="gw-kesiapan-isi">
      <button type="button" onClick={() => setBuka(true)}
        style={{ marginBottom: 12, padding: "6px 12px", borderRadius: 8, border: "1px solid rgba(255,255,255,.35)", background: "rgba(0,0,0,.25)", color: "#fff", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
        📡 Cek siap ke lapangan
      </button>
      </div>
      </div>
      {buka && (
        <Modal title="Siap ke lapangan?" onClose={() => setBuka(false)} width={420}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12, color: siap ? "#166534" : "#92400E" }}>
            {siap ? "Pemeriksaan lolos." : "Belum siap. Selesaikan yang bertanda ⚠️."}
          </div>
          {periksa.map(([ok, judul, saran]) => (
            <div key={judul} style={{ display: "flex", gap: 8, marginBottom: 10, fontSize: 13, color: "#1F2937" }}>
              <span>{ok ? "✅" : "⚠️"}</span>
              <span>{judul}{!ok && <span style={{ display: "block", fontSize: 12, color: "#6B7280" }}>{saran}</span>}</span>
            </div>
          ))}
          <div style={{ fontSize: 12, color: "#6B7280", lineHeight: 1.6 }}>
            Penyimpanan permanen: {persisten ? "aktif" : "tidak dijamin oleh HP ini"}.<br />
            Terakhir, uji sekali: aktifkan Mode Pesawat, tutup aplikasi, buka lagi, pastikan daftar toko muncul.
          </div>
        </Modal>
      )}
    </>
  );
}
