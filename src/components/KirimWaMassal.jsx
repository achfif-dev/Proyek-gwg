import React, { useState } from "react";
import { T } from "../theme/tokens";
import { Btn, Modal } from "./ui";
import { FotoMassal } from "./FotoMassal";
import { salinTeks, shareTextWhatsApp } from "../lib/fileSave";

export function KirimWaMassal({ bagian, foto = [], onClose }) {
  const [terkirim, setTerkirim] = useState({});
  const [info, setInfo] = useState("");
  async function kirim(i) {
    try {
      const hasil = await shareTextWhatsApp(bagian[i], "Rekap Hasil Kontrol");
      if (hasil === "clipboard") setInfo("Teks disalin. Tempel di chat WhatsApp.");
      setTerkirim(p => ({ ...p, [i]: true }));
    } catch (e) {
      if (e?.name !== "AbortError" && !/cancel/i.test(e?.message || "")) setInfo(`Gagal mengirim: ${e?.message || e}`);
    }
  }
  return (
    <Modal title="Kirim rekap ke WhatsApp" onClose={onClose} width={440}>
      {bagian.length > 1 && <p style={{ fontSize: 12.5, margin: "0 0 8px" }}>Rekap panjang, dibagi {bagian.length} bagian. Kirim berurutan ke chat yang sama.</p>}
      <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "inherit", fontSize: 12.5, background: T.gray50, border: `1px solid ${T.gray200}`, borderRadius: 10, padding: 10, maxHeight: 260, overflowY: "auto", margin: "0 0 10px" }}>{bagian.join("\n\n")}</pre>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <Btn variant="secondary" onClick={async () => setInfo(await salinTeks(bagian.join("\n\n")) ? "Semua teks disalin." : "Gagal menyalin.")}>Salin semua</Btn>
        {bagian.map((_, i) => <Btn key={i} onClick={() => kirim(i)}>{terkirim[i] ? "✓ " : ""}{bagian.length > 1 ? `Kirim bagian ${i + 1}` : "Kirim"}</Btn>)}
      </div>
      {info && <div role="status" style={{ fontSize: 12, marginTop: 8 }}>{info}</div>}
      <FotoMassal entri={foto} />
    </Modal>
  );
}
