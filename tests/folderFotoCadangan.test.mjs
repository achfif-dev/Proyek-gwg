import { test } from "node:test";
import assert from "node:assert/strict";
import { urlCadangan } from "../src/lib/fotoKunjungan.js";

// Tanpa env, FOLDER = "gwg" → urutan coba: gwg, lalu consiq/gwg.
const B = "https://res.cloudinary.com/x/image/upload/";

test("pindah ke folder lain, termasuk URL thumbnail", () => {
  assert.equal(urlCadangan(`${B}gwg/master/t1_abc.jpg`), `${B}consiq/gwg/master/t1_abc.jpg`);
  const t = "c_fill,w_160,h_160,f_auto,q_auto/";
  assert.equal(urlCadangan(`${B}${t}gwg/2026/k1_toko_abc`), `${B}${t}consiq/gwg/2026/k1_toko_abc`);
});

test("berhenti setelah folder terakhir dan mengabaikan pratinjau lokal", () => {
  assert.equal(urlCadangan(`${B}consiq/gwg/master/t1_abc.jpg`), null);
  assert.equal(urlCadangan("blob:http://localhost/123"), null);
});
