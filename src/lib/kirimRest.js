// Jalur kirim CADANGAN lewat HTTPS REST (PUT) — tidak bergantung pada satu WebSocket Firebase.
// Dipakai saat socket "tersambung tapi macet": setelah putus-sambung, SDK harus sinkron ulang seluruh
// listener (re-listen toko/kontrol/jurnal…) dan tulisan baru mengantre DI BELAKANG data itu pada socket
// yang sama, bisa puluhan detik. HTTPS biasa (seperti aplikasi lain) tidak ikut macet.
// Tulisan idempoten (PUT nilai yang sama), jadi aman walau SDK juga mengirim entri yang sama nanti.

export function urlTulisRest(dbUrl, basePath, path, token) {
  const segmen = String(path).split("/").map(encodeURIComponent).join("/");
  const dasar = String(dbUrl).replace(/\/+$/, "");
  const root = String(basePath || "").replace(/^\/+|\/+$/g, "");
  return `${dasar}/${root ? root + "/" : ""}${segmen}.json?print=silent&auth=${encodeURIComponent(token)}`;
}

import { tandaUntuk, WAKTU_SERVER } from "./sinkronDelta.js";

const versiOf = (e) => (e ? (e.v ?? e.ts) : undefined);

// Kirim berurutan menurut `ts` (toko sebelum kontrol). Berhenti di galat jaringan/server supaya urutan
// terjaga. 401 → perbarui token sekali lalu ulang entri itu. 403 → dilewati (bukan ditandai ditolak:
// jalur SDK-lah yang mencatat penolakan resmi). `boleh(entry)` = penjaga tambahan (false → dilewati).
export async function kirimEntriRest({ entries, dbUrl, basePath, ambilToken, boleh, fetchImpl, timeoutMs = 15000, maks = 100, tanda = tandaUntuk }) {
  const f = fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  const hasil = { terkirim: [], ditolak: 0, dilewati: 0, berhenti: "" };
  if (!f) { hasil.berhenti = "fetch tidak tersedia"; return hasil; }
  const urut = (entries || []).filter((e) => e && !e.denied && e.path)
    .sort((a, b) => ((a.ts || 0) - (b.ts || 0)) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  let token;
  try { token = await ambilToken(false); } catch (e) { hasil.berhenti = "token: " + (e?.message || e); return hasil; }
  if (!token) { hasil.berhenti = "token kosong"; return hasil; }
  let sudahRefresh = false;
  const put = async (e) => {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const t = setTimeout(() => { try { ctl && ctl.abort(); } catch { /* abaikan */ } }, timeoutMs);
    const nilai = e.value === undefined ? null : e.value;
    const m = tanda(e.path);
    // Dengan penanda: PATCH multi-path (atomik) di basePath.
    const url = m
      ? `${String(dbUrl).replace(/\/+$/, "")}/${basePath}.json?print=silent&auth=${encodeURIComponent(token)}`
      : urlTulisRest(dbUrl, basePath, e.path, token);
    try {
      const batas = new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs + 500));
      return await Promise.race([
        f(url, {
          method: m ? "PATCH" : "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(m ? { [e.path]: nilai, [m]: WAKTU_SERVER } : nilai), signal: ctl ? ctl.signal : undefined,
        }),
        batas,
      ]);
    } finally { clearTimeout(t); }
  };
  for (let i = 0; i < urut.length && hasil.terkirim.length < maks; i++) {
    const e = urut[i];
    if (boleh && !boleh(e)) { hasil.dilewati++; continue; }
    try {
      let res = await put(e);
      if (res.status === 401 && !sudahRefresh) {
        sudahRefresh = true;
        token = await ambilToken(true);
        res = await put(e);
      }
      if (res.ok) hasil.terkirim.push({ path: e.path, value: e.value, ts: e.ts, v: e.v, _v: versiOf(e) });
      else if (res.status === 401) { hasil.berhenti = "auth"; break; }
      else if (res.status === 403) hasil.ditolak++;
      else { hasil.berhenti = "http " + res.status; break; }
    } catch (err) { hasil.berhenti = String(err?.message || err).slice(0, 60); break; }
  }
  return hasil;
}
