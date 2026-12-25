import React, { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { T } from "../theme/tokens";
import { Btn, Modal } from "./ui";
import { fieldFoto, SLOT_KEYS, langgananAntreanFoto } from "../lib/fotoKunjungan";
import { kumpulkanFotoKontrol } from "../lib/waKontrol";
import { salinTeks, saveOrShareBlob, shareTextWhatsApp } from "../lib/fileSave";

const keBase64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onloadend = () => res(String(r.result).split(",")[1]);
  r.onerror = rej;
  r.readAsDataURL(blob);
});
const namaFile = (rec, f) => `kontrol-${String(rec.id).replace(/[^A-Za-z0-9_-]/g, "_")}-${f.slot}.jpg`;

// Foto disiapkan saat modal dibuka, supaya tombol Kirim bisa langsung memanggil lembar bagikan
// (browser menolak navigator.share kalau jedanya terlalu lama sejak ketukan).
export function KirimWaKontrol({ rec, teks, jumlahDiharapkan = 0, onClose }) {
  const [siap, setSiap] = useState(null); // { hasil, gagal }
  const [pratinjau, setPratinjau] = useState([]);
  const [tunggu, setTunggu] = useState(jumlahDiharapkan);
  const [versi, setVersi] = useState(0);
  const [info, setInfo] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const tersimpan = useRef({});
  const tokenFoto = SLOT_KEYS.map(k => rec[fieldFoto(k)] || "").join("|");

  useEffect(() => langgananAntreanFoto(() => setVersi(v => v + 1)), []);
  useEffect(() => { const id = setTimeout(() => setTunggu(0), 8000); return () => clearTimeout(id); }, []);
  useEffect(() => {
    let hidup = true;
    kumpulkanFotoKontrol(rec, tersimpan.current).then(h => { if (hidup) setSiap(h); });
    return () => { hidup = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.id, tokenFoto, versi]);
  useEffect(() => {
    const urls = (siap?.hasil || []).map(f => ({ ...f, url: URL.createObjectURL(f.blob) }));
    setPratinjau(urls);
    return () => urls.forEach(u => URL.revokeObjectURL(u.url));
  }, [siap]);

  const menyiapkan = !siap || siap.hasil.length < tunggu;

  async function kirim(denganFoto) {
    const daftar = denganFoto ? siap?.hasil || [] : [];
    setSibuk(true); setInfo("");
    try {
      if (!daftar.length) {
        const hasil = await shareTextWhatsApp(teks, "Hasil Kontrol");
        if (hasil === "clipboard") setInfo("Teks disalin. Tempel di chat WhatsApp.");
      } else if (Capacitor.isNativePlatform()) {
        await salinTeks(teks);
        const files = [];
        for (const f of daftar) {
          const r = await Filesystem.writeFile({ path: namaFile(rec, f), data: await keBase64(f.blob), directory: Directory.Cache });
          files.push(r.uri);
        }
        await Share.share({ text: teks, files, dialogTitle: "Kirim via WhatsApp" });
        setInfo("Kalau teksnya tidak ikut, tempel (paste) di WhatsApp — sudah disalin.");
      } else {
        const files = daftar.map(f => new File([f.blob], namaFile(rec, f), { type: "image/jpeg" }));
        const disalin = salinTeks(teks);
        if (navigator.canShare?.({ files })) {
          await navigator.share({ files, text: teks });
          if (await disalin) setInfo("Kalau teksnya tidak ikut, tempel (paste) di WhatsApp — sudah disalin.");
        } else {
          // Browser desktop: tidak bisa melampirkan file otomatis → unduh foto, buka WhatsApp berisi teks.
          for (const f of daftar) await saveOrShareBlob(f.blob, namaFile(rec, f));
          await shareTextWhatsApp(teks, "Hasil Kontrol");
          setInfo(`${daftar.length} foto diunduh. Lampirkan di chat WhatsApp.`);
        }
      }
    } catch (e) {
      if (e?.name !== "AbortError" && !/cancel/i.test(e?.message || "")) setInfo(`Gagal mengirim: ${e?.message || e}`);
    } finally { setSibuk(false); }
  }

  return (
    <Modal title="Kirim ke WhatsApp" onClose={onClose} width={440}>
      <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "inherit", fontSize: 12.5, background: T.gray50, border: `1px solid ${T.gray200}`, borderRadius: 10, padding: 10, maxHeight: 220, overflowY: "auto", margin: "0 0 10px" }}>{teks}</pre>
      {pratinjau.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          {pratinjau.map(f => <img key={f.slot} src={f.url} alt={f.label} style={{ width: 80, height: 80, objectFit: "cover", borderRadius: 8 }} />)}
        </div>
      )}
      {menyiapkan && <div style={{ fontSize: 12, color: T.gray600, marginBottom: 8 }}>Menyiapkan foto…</div>}
      {!menyiapkan && siap.gagal.length > 0 && <div style={{ fontSize: 12, color: "#92400E", marginBottom: 8 }}>Tidak bisa mengambil {siap.gagal.join(", ")} (periksa koneksi).</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <Btn variant="secondary" onClick={onClose}>Tutup</Btn>
        {(menyiapkan || siap.hasil.length > 0) && <Btn variant="secondary" disabled={sibuk} onClick={() => kirim(false)}>Teks saja</Btn>}
        <Btn disabled={sibuk || menyiapkan} onClick={() => kirim(true)}>{siap?.hasil.length ? `Kirim + ${siap.hasil.length} foto` : "Kirim"}</Btn>
      </div>
      {info && <div role="status" style={{ fontSize: 12, color: T.gray800, marginTop: 8 }}>{info}</div>}
    </Modal>
  );
}
