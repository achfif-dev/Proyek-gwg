// ─────────────────────────────────────────────────────────────────────────────
//  RUNNER LATAR BELAKANG (@capacitor/background-runner) — kirim antrean saat aplikasi TERTUTUP
// ─────────────────────────────────────────────────────────────────────────────
// Berjalan di mesin JS terpisah (tanpa DOM / IndexedDB / SDK Firebase).
//  • Aplikasi menulis salinan antrean (cq_antrean) & kredensial (cq_kred) LANGSUNG ke SharedPreferences
//    yang sama dengan CapacitorKV (@capacitor/preferences, group = label runner). Lihat lib/latarBelakang.js.
//  • Runner TIDAK pernah menulis cq_antrean; yang terkirim dicatat di cq_terkirim.
//  • Sebelum tiap kiriman antrean dibaca ulang: entri yang sudah dikirim/diganti aplikasi dilewati.
//  • Mesin ini mengembalikan status -1 untuk SEMUA balasan HTTP >= 400 (tidak bisa membedakan ditolak
//    rules dari galat jaringan). Entri gagal dilewati, bukan menghentikan seluruh antrean.
// Wajib: SETIAP handler memanggil resolve()/reject(). Jangan menulis token/URL bertoken ke console.

var KV_ANTREAN = "cq_antrean", KV_KRED = "cq_kred", KV_TERKIRIM = "cq_terkirim";
var BATAS_WAKTU_MS = 25000;   // anggaran waktu per eksekusi (disarankan ≤30 dtk)
var BATAS_ENTRI = 200;        // maks entri per eksekusi
var TIMEOUT_HTTP_MS = 12000;
var BATAS_GAGAL_BERUNTUN = 15;
var MAKS_CATATAN = 1000;

function kvGet(k) {
  try { var r = CapacitorKV.get(k); return Promise.resolve(r).then(function (x) { return x && x.value != null ? x.value : null; }); }
  catch (e) { return Promise.resolve(null); }
}
function kvSet(k, v) { try { return Promise.resolve(CapacitorKV.set(k, v)); } catch (e) { return Promise.resolve(); } }
function kvRemove(k) { try { return Promise.resolve(CapacitorKV.remove(k)); } catch (e) { return Promise.resolve(); } }
function parse(s, dflt) { try { var v = JSON.parse(s); return v == null ? dflt : v; } catch (e) { return dflt; } }
function bacaJson(res) {
  if (res && typeof res.json === "function") return res.json();
  return res.text().then(function (t) { return JSON.parse(t); });
}
// fetch dengan batas waktu (fetch runner tidak punya AbortController yang terjamin).
function fetchBatas(url, opsi) {
  return new Promise(function (ok, gagal) {
    var selesai = false;
    var t = setTimeout(function () { if (!selesai) { selesai = true; gagal(new Error("timeout")); } }, TIMEOUT_HTTP_MS);
    fetch(url, opsi).then(
      function (r) { if (!selesai) { selesai = true; clearTimeout(t); ok(r); } },
      function (e) { if (!selesai) { selesai = true; clearTimeout(t); gagal(e); } }
    );
  });
}
function urlTulis(kred, path, idToken) {
  var segmen = String(path).split("/").map(encodeURIComponent).join("/");
  var dasar = String(kred.dbUrl).replace(/\/+$/, "");
  var root = String(kred.basePath || "").replace(/^\/+|\/+$/g, "");
  return dasar + "/" + (root ? root + "/" : "") + segmen + ".json?print=silent&auth=" + encodeURIComponent(idToken);
}

// Pastikan ID token berlaku; perbarui lewat refresh token bila hampir/sudah kedaluwarsa.
function pastikanToken(kred, paksa) {
  var now = Date.now();
  if (!paksa && kred.idToken && kred.exp && kred.exp - 60000 > now) return Promise.resolve(kred);
  if (!kred.refreshToken || !kred.apiKey) return Promise.reject(new Error("kredensial tidak lengkap"));
  return fetchBatas("https://securetoken.googleapis.com/v1/token?key=" + encodeURIComponent(kred.apiKey), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(kred.refreshToken),
  }).then(function (res) {
    if (!res.ok) { var e = new Error("refresh token gagal: " + res.status); e.status = res.status; throw e; }
    return bacaJson(res);
  }).then(function (j) {
    var lama = kred.refreshToken;
    kred.idToken = j.id_token;
    kred.refreshToken = j.refresh_token || kred.refreshToken;
    kred.exp = Date.now() + (parseInt(j.expires_in, 10) || 3600) * 1000;
    // Jangan menghidupkan kembali kredensial yang sudah dihapus (logout) atau diganti selagi menunggu.
    return kvGet(KV_KRED).then(function (s) {
      if (parse(s, {}).refreshToken !== lama) return kred;
      return kvSet(KV_KRED, JSON.stringify(kred)).then(function () { return kred; });
    });
  });
}

// Kirim satu entri. Hasil: true (diterima server) | false (ditolak / galat jaringan).
function kirimSatu(kred, e) {
  var opsi = { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(e.value === undefined ? null : e.value) };
  var url = urlTulis(kred, e.path, kred.idToken);
  if (e.tanda) { // PATCH atomik: data + penanda perubahan
    var isi = {};
    isi[e.path] = e.value === undefined ? null : e.value;
    isi[e.tanda] = { ".sv": "timestamp" };
    opsi.method = "PATCH";
    opsi.body = JSON.stringify(isi);
    url = String(kred.dbUrl).replace(/\/+$/, "") + "/" + kred.basePath + ".json?print=silent&auth=" + encodeURIComponent(kred.idToken);
  }
  return fetchBatas(url, opsi).then(function (res) { return !!res.ok; }, function () { return false; });
}

// Kunci record: semua path di bawahnya harus terkirim berurutan.
function kunciRecord(path) {
  var p = String(path).split("/");
  var n = (p[0] === "kontrol" || p[0] === "jurnalUmum" || p[0] === "saldoAkunBulanan") ? 3 : 2;
  return p.slice(0, n).join("/");
}
var kunciEntri = function (e) { return e.path + "|" + e.v; };

function kirimAntrean() {
  var mulai = Date.now();
  var ringkas = { terkirim: 0, gagal: 0, dilewati: 0, sisa: 0, henti: "" };
  return Promise.all([kvGet(KV_KRED), kvGet(KV_ANTREAN), kvGet(KV_TERKIRIM)]).then(function (v) {
    var kred = parse(v[0], null);
    var mentah = v[1];
    var sudah = {}; parse(v[2], []).forEach(function (x) { sudah[x.path + "|" + x.v] = true; });
    var antrean = parse(mentah, []).filter(function (e) { return !sudah[kunciEntri(e)]; });
    if (!kred || !antrean.length) { ringkas.sisa = antrean.length; return ringkas; }
    antrean.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    var masihAda = null; // null = antrean tidak berubah sejak dibaca
    var macet = {};      // record yang gagal pada putaran ini
    var beruntun = 0;

    function catat(e) {
      return kvGet(KV_TERKIRIM).then(function (t) {
        var d = parse(t, []); d.push({ path: e.path, v: e.v });
        return kvSet(KV_TERKIRIM, JSON.stringify(d.slice(-MAKS_CATATAN)));
      });
    }
    // Aplikasi bisa mengirim/mengganti entri atau logout selagi runner berjalan.
    function segarkan() {
      return Promise.all([kvGet(KV_ANTREAN), kvGet(KV_KRED)]).then(function (x) {
        if (!x[1]) return false;
        if (x[0] !== mentah) {
          mentah = x[0]; masihAda = {};
          parse(mentah, []).forEach(function (e) { masihAda[kunciEntri(e)] = true; });
        }
        return true;
      });
    }
    function langkah(i, dicoba) {
      if (i >= antrean.length || dicoba >= BATAS_ENTRI) return Promise.resolve();
      if (Date.now() - mulai > BATAS_WAKTU_MS) { ringkas.henti = "waktu"; return Promise.resolve(); }
      if (beruntun >= BATAS_GAGAL_BERUNTUN) { ringkas.henti = "gagal beruntun"; return Promise.resolve(); }
      var e = antrean[i];
      return segarkan().then(function (lanjut) {
        if (!lanjut) { ringkas.henti = "logout"; return null; }
        if (masihAda && !masihAda[kunciEntri(e)]) { ringkas.dilewati++; return langkah(i + 1, dicoba); }
        var toko = e.value && e.value.tokoId;
        if (macet[kunciRecord(e.path)] || (toko && macet["toko/" + toko])) {
          macet[kunciRecord(e.path)] = true; ringkas.dilewati++; return langkah(i + 1, dicoba);
        }
        return kirimSatu(kred, e).then(function (ok) {
          if (!ok) { macet[kunciRecord(e.path)] = true; ringkas.gagal++; beruntun++; return langkah(i + 1, dicoba + 1); }
          beruntun = 0; ringkas.terkirim++;
          return catat(e).then(function () { return langkah(i + 1, dicoba + 1); });
        });
      });
    }
    return pastikanToken(kred, false)
      .then(function () { return langkah(0, 0); })
      .catch(function (err) { ringkas.henti = ringkas.henti || (err && err.message ? String(err.message).slice(0, 60) : "galat"); })
      .then(function () { ringkas.sisa = antrean.length - ringkas.terkirim; return ringkas; });
  });
}

addEventListener("kirimAntrean", function (resolve, reject) {
  kirimAntrean().then(function (r) { resolve(r); }, function (e) { reject(e && e.message ? e.message : "galat"); });
});
