// Edit per-field ke record yang sudah dihapus tidak boleh menghidupkannya lagi ("data hantu").
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const snap = (v) => ({
  exists: () => v !== null && v !== undefined,
  hasChildren: (ks) => !!v && ks.every((k) => v[k] !== undefined),
});
for (const file of ["database_rules_v35_anti_data_hantu.json"]) {
  const r = JSON.parse(readFileSync(new URL("../firebase-rules/" + file, import.meta.url), "utf8")).rules;
  const sh = r[Object.keys(r).find((k) => k.endsWith("_data"))].shared;
  const kasus = [
    ["toko", sh.toko.$tokoId, "nama"],
    ["kontrol", sh.kontrol.$tahun.$id, "tokoId"],
    ["penyesuaian", sh.penyesuaian.$id, "tokoId"],
  ];
  for (const [nama, node, wajib] of kasus) {
    // Hanya bagian syarat keberadaan; sisa ekspresi (lokasi dsb.) diuji di tes lain.
    const syarat = `data.exists() || newData.hasChildren(['id','${wajib}'])`;
    const boleh = (lama, baru) => new Function("data", "newData", `return (${syarat});`)(snap(lama), snap(baru));
    test(`${file}: ${nama} menolak record hantu`, () => {
      assert.ok(node[".validate"] === syarat || node[".validate"].startsWith(`(${syarat}) && (`));
      assert.equal(boleh(null, { catatan: "x" }), false);
      assert.equal(boleh(null, { id: "1" }), false);
      assert.equal(boleh(null, { [wajib]: "x" }), false);
      assert.equal(boleh(null, { id: "1", [wajib]: "x" }), true);
      assert.equal(boleh({ id: "1" }, { id: "1", catatan: "x" }), true);
    });
  }
}
