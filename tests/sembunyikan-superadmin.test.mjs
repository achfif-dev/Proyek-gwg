import test from "node:test";
import assert from "node:assert/strict";
import { tampilkanDaftar } from "../src/lib/sembunyikanSuperAdmin.js";

const isSuper = (e) => e?.toLowerCase() === "vendor@contoh.com";
const daftar = [{ email: "Vendor@Contoh.com", role: "Admin" }, { email: "a@klien.com", role: "Admin" }, { role: "Viewer" }];

test("Admin klien tidak melihat Super Admin (huruf besar/kecil diabaikan)", () => {
  const r = tampilkanDaftar(daftar, false, isSuper);
  assert.equal(r.length, 2);
  assert.ok(r.every((p) => !isSuper(p.email)));
});
test("Super Admin melihat semua", () => {
  assert.equal(tampilkanDaftar(daftar, true, isSuper).length, 3);
});
test("daftar kosong/undefined aman", () => {
  assert.deepEqual(tampilkanDaftar(undefined, false, isSuper), []);
});
