// ─────────────────────────────────────────────────────────────────────────────
//  RUNNER LATAR BELAKANG (@capacitor/background-runner) — kirim antrean saat aplikasi TERTUTUP
// ─────────────────────────────────────────────────────────────────────────────
// Berjalan di mesin JS terpisah (tanpa DOM / IndexedDB / SDK Firebase). Karena itu:
//  • Antrean tulis (IndexedDB di WebView) DISALIN ke sini oleh aplikasi saat masuk background
//    (event "simpanAntrean") dan disimpan di CapacitorKV.
//  • Pengiriman memakai REST API Firebase Realtime Database (PUT) dengan ID token yang
//    diperbarui lewat refresh token (securetoken.googleapis.com).
//  • Setelah terkirim, path+versi dicatat; aplikasi mengambilnya saat dibuka (event "ambilHasil")
//    lalu menghapus entri yang sama (versi cocok) dari antrean IndexedDB. Bila catatan ini
//    tak sampai, aplikasi mengirim ulang — aman karena tulisan idempoten (set nilai yang sama).
// Wajib: SETIAP handler memanggil resolve()/reject(), kalau tidak OS bisa mematikan runner.
// Jangan menulis token/URL berisi token ke console.

var KV_ANTREAN = "cq_antrean", KV_KRED = "cq_kred", KV_TERKIRIM = "cq_terkirim";
var BATAS_WAKTU_MS = 25000;   // anggaran waktu per eksekusi (disarankan ≤30 dtk)
var BATAS_ENTRI = 200;        // maks entri per eksekusi
var TIMEOUT_HTTP_MS = 12000;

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
    kred.idToken = j.id_token;
    kred.refreshToken = j.refresh_token || kred.refreshToken;
    kred.exp = Date.now() + (parseInt(j.expires_in, 10) || 3600) * 1000;
    return kvSet(KV_KRED, JSON.stringify(kred)).then(function () { return kred; });
  });
}

// Kirim satu entri. Hasil: "ok" | "ditolak" (403) | "ulang-token" (401) | lempar error (jaringan/server).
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
  return fetchBatas(url, opsi).then(function (res) {
    if (res.ok) return "ok";
    if (res.status === 401) return "ulang-token";
    if (res.status === 403) return "ditolak";
    var err = new Error("http " + res.status); err.status = res.status; throw err;
  });
}

function kirimAntrean() {
  var mulai = Date.now();
  var ringkas = { terkirim: 0, ditolak: 0, sisa: 0, henti: "" };
  return Promise.all([kvGet(KV_KRED), kvGet(KV_ANTREAN), kvGet(KV_TERKIRIM)]).then(function (v) {
    var kred = parse(v[0], null);
    var antrean = parse(v[1], []);
    var terkirim = parse(v[2], []);
    if (!kred || !antrean.length) { ringkas.sisa = antrean.length; return ringkas; }
    antrean.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    var ditolakSet = {};
    var sisa = antrean.slice();

    function simpan() {
      return Promise.all([kvSet(KV_ANTREAN, JSON.stringify(sisa)), kvSet(KV_TERKIRIM, JSON.stringify(terkirim))]);
    }
    function langkah(i, sudahRefresh) {
      if (i >= antrean.length || i >= BATAS_ENTRI) return Promise.resolve();
      if (Date.now() - mulai > BATAS_WAKTU_MS) { ringkas.henti = "waktu"; return Promise.resolve(); }
      var e = antrean[i];
      return kirimSatu(kred, e).then(function (h) {
        if (h === "ulang-token") {
          if (sudahRefresh) { ringkas.henti = "auth"; return null; }
          return pastikanToken(kred, true).then(function () { return langkah(i, true); });
        }
        if (h === "ok") {
          terkirim.push({ path: e.path, v: e.v });
          sisa = sisa.filter(function (x) { return x.path !== e.path; });
          ringkas.terkirim++;
        } else { // ditolak rules: biarkan aplikasi yang menandai & menampilkan banner saat dibuka
          ditolakSet[e.path] = true; ringkas.ditolak++;
          sisa = sisa.filter(function (x) { return x.path !== e.path; });
        }
        return langkah(i + 1, false);
      });
    }
    return pastikanToken(kred, false)
      .then(function () { return langkah(0, false); })
      .catch(function (err) { ringkas.henti = ringkas.henti || (err && err.message ? String(err.message).slice(0, 60) : "galat"); })
      .then(function () { return simpan(); })
      .then(function () { ringkas.sisa = sisa.length; return ringkas; });
  });
}

addEventListener("kirimAntrean", function (resolve, reject) {
  kirimAntrean().then(function (r) { resolve(r); }, function (e) { reject(e && e.message ? e.message : "galat"); });
});

// details: { entries:[{path,value,ts,v}], kredensial:{apiKey,dbUrl,basePath,refreshToken} | null }
addEventListener("simpanAntrean", function (resolve, reject, args) {
  var d = args || {};
  var entries = Array.isArray(d.entries) ? d.entries : [];
  Promise.resolve().then(function () { return kvGet(KV_TERKIRIM); }).then(function (t) {
    var sudah = {}; parse(t, []).forEach(function (x) { sudah[x.path + "|" + x.v] = true; });
    // entri yang SUDAH dikirim runner tapi belum diakui aplikasi tidak perlu dikirim lagi
    var baru = entries.filter(function (e) { return !sudah[e.path + "|" + e.v]; });
    var ops = [kvSet(KV_ANTREAN, JSON.stringify(baru))];
    if (d.kredensial && d.kredensial.refreshToken) {
      ops.push(kvGet(KV_KRED).then(function (s) {
        var lama = parse(s, {});
        var k = d.kredensial;
        var sama = lama.refreshToken === k.refreshToken;
        return kvSet(KV_KRED, JSON.stringify({
          apiKey: k.apiKey, dbUrl: k.dbUrl, basePath: k.basePath, refreshToken: k.refreshToken,
          idToken: sama ? lama.idToken : "", exp: sama ? lama.exp : 0,
        }));
      }));
    }
    return Promise.all(ops);
  }).then(function () { resolve({ disimpan: entries.length }); }, function (e) { reject(e && e.message ? e.message : "galat"); });
});

// Dipanggil aplikasi saat dibuka: kembalikan daftar {path,v} yang sudah dikirim, lalu kosongkan.
addEventListener("ambilHasil", function (resolve, reject) {
  kvGet(KV_TERKIRIM).then(function (t) {
    var daftar = parse(t, []);
    return kvRemove(KV_TERKIRIM).then(function () { resolve({ terkirim: daftar }); });
  }).catch(function (e) { reject(e && e.message ? e.message : "galat"); });
});

// Dipanggil saat logout: hapus semua data & kredensial.
addEventListener("hapusKredensial", function (resolve, reject) {
  Promise.all([kvRemove(KV_KRED), kvRemove(KV_ANTREAN), kvRemove(KV_TERKIRIM)])
    .then(function () { resolve({ ok: true }); }, function (e) { reject(e && e.message ? e.message : "galat"); });
});
