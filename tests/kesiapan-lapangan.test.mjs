import test from "node:test";
import assert from "node:assert/strict";
import { ringkasTertahan } from "../src/lib/kesiapanLapangan.js";

test("ringkasTertahan: umur dihitung dari entri tertua, data maupun foto", () => {
  const now = 10 * 86400000;
  assert.deepEqual(ringkasTertahan([], [], now), { data: 0, foto: 0, total: 0, hari: 0, lama: false });
  assert.equal(ringkasTertahan([{ ts: now - 3600000 }], [], now).lama, false);
  assert.deepEqual(ringkasTertahan([{ ts: now }], [{ ts: now - 2 * 86400000 }], now), { data: 1, foto: 1, total: 2, hari: 2, lama: true });
});
