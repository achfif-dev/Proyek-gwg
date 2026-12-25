import React, { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { Btn } from "./ui";
import { SLOT_FOTO, fieldFoto, daftarAntreanFoto } from "../lib/fotoKunjungan";
import { kumpulkanFotoKontrol } from "../lib/waKontrol";
import { saveOrShareBlob } from "../lib/fileSave";

const PER_KIRIM = 10; // batas jumlah file sekali bagikan di Chrome Android

// Tulis nomor & nama toko di bawah foto, karena WhatsApp tidak menampilkan nama file.
async function beriLabel(blob, teks) {
  try {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext("2d");
    x.drawImage(bmp, 0, 0);
    const h = Math.round(Math.max(28, c.width * 0.06));
    x.fillStyle = "rgba(0,0,0,.65)"; x.fillRect(0, c.height - h, c.width, h);
    x.fillStyle = "#fff"; x.font = `600 ${Math.round(h * 0.55)}px sans-serif`; x.textBaseline = "middle";
    x.fillText(teks, h * 0.3, c.height - h / 2, c.width - h * 0.6);
    bmp.close?.();
    return (await new Promise(res => c.toBlob(res, "image/jpeg", 0.8))) || blob;
  } catch { return blob; }
}
const keBase64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onloadend = () => res(String(r.result).split(",")[1]);
  r.onerror = rej;
  r.readAsDataURL(blob);
});

// `entri` = [{ rec, label }]. Foto disiapkan per kelompok, lalu dikirim lewat ketukan kedua
// (browser menolak navigator.share kalau jedanya terlalu lama sejak ketukan).
export function FotoMassal({ entri }) {
  const [daftar, setDaftar] = useState(null);
  const [mulai, setMulai] = useState(0);
  const [siap, setSiap] = useState(null); // { files, gagal }
  const [sibuk, setSibuk] = useState(false);
  const [info, setInfo] = useState("");
  const cache = useRef(new Map());
  // Daftar dibekukan saat modal dibuka supaya urutan kelompok tidak bergeser.
  useEffect(() => {
    daftarAntreanFoto().then(antre => setDaftar(entri.flatMap(e => SLOT_FOTO
      .filter(s => e.rec[fieldFoto(s.key)] || antre.some(a => a.jenis !== "toko" && a.refId === e.rec.id && a.slot === s.key))
      .map(s => ({ ...e, slot: s.key, nama: s.label })))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!daftar?.length) return null;
  const akhir = Math.min(mulai + PER_KIRIM, daftar.length);

  async function siapkan() {
    setSibuk(true); setInfo("");
    const files = [], gagal = [];
    try {
      for (let i = mulai; i < akhir; i++) {
        const d = daftar[i];
        if (!cache.current.has(d.rec.id)) cache.current.set(d.rec.id, (await kumpulkanFotoKontrol(d.rec)).hasil);
        const f = cache.current.get(d.rec.id).find(h => h.slot === d.slot);
        if (!f) { gagal.push(`${d.label} (${d.nama})`); cache.current.delete(d.rec.id); continue; }
        const blob = await beriLabel(f.blob, `${d.label} · ${d.nama}`);
        files.push(new File([blob], `foto-${String(i + 1).padStart(3, "0")}.jpg`, { type: "image/jpeg" }));
      }
      setSiap({ files, gagal });
    } catch (e) { setInfo(`Gagal menyiapkan foto: ${e?.message || e}`); }
    finally { setSibuk(false); }
  }

  async function kirim() {
    setSibuk(true); setInfo("");
    try {
      const { files } = siap;
      if (Capacitor.isNativePlatform()) {
        const uris = [];
        for (const f of files) uris.push((await Filesystem.writeFile({ path: f.name, data: await keBase64(f), directory: Directory.Cache })).uri);
        await Share.share({ files: uris, dialogTitle: "Kirim via WhatsApp" });
      } else if (navigator.canShare?.({ files })) {
        await navigator.share({ files });
      } else {
        for (const f of files) await saveOrShareBlob(f, f.name);
        setInfo(`${files.length} foto diunduh. Lampirkan di chat WhatsApp.`);
      }
      setMulai(akhir >= daftar.length ? 0 : akhir);
      setSiap(null);
      if (akhir >= daftar.length) setInfo(p => p || "Semua foto sudah dibagikan.");
    } catch (e) {
      if (e?.name !== "AbortError" && !/cancel/i.test(e?.message || "")) setInfo(`Gagal mengirim: ${e?.message || e}`);
    } finally { setSibuk(false); }
  }

  const rentang = `${mulai + 1}–${akhir} dari ${daftar.length}`;
  return (
    <div style={{ marginTop: 12, borderTop: "1px solid #E5E7EB", paddingTop: 10 }}>
      {siap?.files.length
        ? <Btn disabled={sibuk} onClick={kirim}>{`Kirim foto ${rentang}`}</Btn>
        : <Btn variant="secondary" disabled={sibuk} onClick={siapkan}>{sibuk ? "Menyiapkan foto…" : `Siapkan foto ${rentang}`}</Btn>}
      {siap?.gagal.length > 0 && <div style={{ fontSize: 12, color: "#92400E", marginTop: 6 }}>Tidak bisa diambil (periksa koneksi): {siap.gagal.join(", ")}</div>}
      {info && <div role="status" style={{ fontSize: 12, marginTop: 6 }}>{info}</div>}
    </div>
  );
}
