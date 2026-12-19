import React from "react";
import { T } from "../theme/tokens";

const fmtTgl = (ts) => (ts ? new Date(ts).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "");

// Peringatan langganan untuk pengguna klien. Tidak tampil bila lisensi aktif/belum diatur.
export function BannerLisensi({ lisensi, isSuperAdmin }) {
  if (!lisensi?.peringatan) return null;
  const { kode, aktifSampai, sisaHari, sisaTenggangHari, pesan, terblokir } = lisensi;
  const merah = terblokir;
  let judul = "";
  let isi = "";
  if (kode === "segera") {
    judul = sisaHari === 0 ? "Langganan berakhir hari ini." : `Langganan berakhir ${sisaHari} hari lagi (${fmtTgl(aktifSampai)}).`;
    isi = "Perpanjang sebelum masa aktif habis supaya aplikasi tetap bisa dipakai untuk mencatat data.";
  } else if (kode === "tenggang") {
    judul = `Langganan berakhir pada ${fmtTgl(aktifSampai)}. Masa tenggang tersisa ${sisaTenggangHari ?? "beberapa"} hari.`;
    isi = "Setelah masa tenggang, aplikasi hanya bisa dibaca (data tidak bisa ditambah atau diubah). Data Anda tetap aman.";
  } else {
    judul = kode === "nonaktif" ? "Layanan dinonaktifkan." : "Langganan berakhir. Aplikasi dalam mode baca-saja.";
    isi = "Anda masih bisa melihat dan mengekspor data. Menambah atau mengubah data tersedia lagi setelah langganan diperpanjang.";
  }
  return (
    <div style={{ background: merah ? T.redLt : T.orangeLt, border: `1.5px solid ${merah ? T.red : T.orange}`, borderRadius: 10, padding: "12px 14px", marginBottom: 12, fontSize: 12, color: T.gray800, lineHeight: 1.6 }}>
      <b>{judul}</b>
      <div>{isi}</div>
      {pesan && <div style={{ marginTop: 6 }}>{pesan}</div>}
      {isSuperAdmin && <div style={{ marginTop: 6, color: T.gray600 }}>Anda Super Admin: tetap bisa menulis data. Atur di menu ☰ → Lisensi Klien.</div>}
    </div>
  );
}
