// Tag lokasi kunjungan: helper + rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wajibLokasi, ambilLokasi } from "../src/lib/lokasi.js";

const sh = JSON.parse(readFileSync(new URL("../firebase-rules/database_rules_v28_lokasi.json", import.meta.url), "utf8")).rules.gwg_data.shared;
const enc = (e) => e.toLowerCase().replace(/\./g, "_dot_").replace(/@/g, "_at_");
function snap(tree, path = []) {
  const get = () => path.reduce((n, k) => (n == null ? undefined : n[k]), tree);
  return {
    child: (p) => snap(tree, [...path, ...String(p).split("/")]),
    val: () => get() ?? null,
    exists: () => get() != null,
    isNumber: () => typeof get() === "number",
    isString: () => typeof get() === "string",
    isBoolean: () => typeof get() === "boolean",
    hasChildren: (k) => !!get() && typeof get() === "object" && (k || []).every((x) => x in get()),
  };
}
const run = (expr, v) => new Function(...Object.keys(v), `return (${expr});`)(...Object.values(v));

const S = "sales@x.com", M = "manajer@x.com";
const auth = (email) => ({ token: { email, email_verified: true } });
const data = ({ wajib = true, bebas = false, lokasi } = {}) => ({ gwg_data: { shared: {
  pengguna: { ["U_" + enc(S)]: { role: "Sales", bebasLokasi: bebas }, ["U_" + enc(M)]: { role: "Manajer" } },
  pengaturan: { lokasi: { wajib, diaktifkanAt: 1000 } },
  ...(lokasi ? { lokasiKunjungan: { K1: lokasi } } : {}),
} } });
const bolehKunjungan = (opsi, { email = S, createdAt = 2000 } = {}) => run(sh.kontrol.$tahun.$id[".validate"], {
  auth: auth(email), root: snap(data(opsi)), data: snap({}, ["x"]), newData: snap({ createdAt }), $id: "K1",
});

test("kunjungan Sales wajib punya lokasi miliknya saat saklar aktif", () => {
  assert.equal(bolehKunjungan({}), false);
  assert.equal(bolehKunjungan({ lokasi: { email: S } }), true);
  assert.equal(bolehKunjungan({ lokasi: { email: "lain@x.com" } }), false);
});
test("pengecualian: saklar mati, sales dibebaskan, Manajer, dibuat sebelum diaktifkan", () => {
  assert.equal(bolehKunjungan({ wajib: false }), true);
  assert.equal(bolehKunjungan({ bebas: true }), true);
  assert.equal(bolehKunjungan({}, { email: M }), true);
  assert.equal(bolehKunjungan({}, { createdAt: 500 }), true);
});
test("Sales tidak bisa mengubah atau menghapus lokasi yang sudah tersimpan", () => {
  const lama = { lat: 1, lng: 2, at: 3, akurasi: 4, email: S };
  const tulis = (baru, sudahAda) => run(sh.lokasiKunjungan.$id[".write"], {
    auth: auth(S), root: snap(data()), data: snap(sudahAda ? lama : {}, sudahAda ? [] : ["x"]), newData: snap(baru ?? {}, baru ? [] : ["x"]),
  });
  assert.equal(tulis(lama, false), true);
  assert.equal(tulis(lama, true), true); // kirim ulang antrean yang sama
  assert.equal(tulis({ ...lama, lat: 9 }, true), false);
  assert.equal(tulis(null, true), false);
});
test("helper: wajibLokasi dan ambilLokasi", async () => {
  const db = { pengaturan: [{ id: "lokasi", wajib: true }] };
  assert.equal(wajibLokasi(db, { role: "Sales" }), true);
  assert.equal(wajibLokasi(db, { role: "Sales", bebasLokasi: true }), false);
  assert.equal(wajibLokasi(db, { role: "Admin" }), false);
  const ok = { getCurrentPosition: (f) => f({ coords: { latitude: -7, longitude: 110, accuracy: 12.4 } }) };
  assert.equal((await ambilLokasi(ok)).akurasi, 12);
  await assert.rejects(ambilLokasi({ getCurrentPosition: (_, g) => g({ code: 1 }) }), /Izin lokasi ditolak/);
});
