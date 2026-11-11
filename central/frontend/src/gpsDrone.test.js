import { test } from "node:test";
import assert from "node:assert/strict";
import { gpsDroneView } from "./gpsDrone.js";

test("GPS view expires online and fix locally, including when WebSocket stops updating", () => {
  const d = { serverTime: "2026-11-11T12:00:00Z", lastSeen: "2026-11-11T12:00:00Z", latest: { fix: true, fixAgeMs: 100 } };
  assert.deepEqual(gpsDroneView(d, 2000, true), { state: "online", fresh: true });
  assert.deepEqual(gpsDroneView(d, 6000, true), { state: "online", fresh: false });
  assert.deepEqual(gpsDroneView(d, 10000, true), { state: "offline", fresh: false });
  assert.deepEqual(gpsDroneView(d, 0, false), { state: "unknown", fresh: false });
  assert.equal(gpsDroneView({ ...d, latest: { fix: false } }, 0, true).fresh, false);
  assert.equal(gpsDroneView({ ...d, lastSeen: null }, 0, true).state, "offline");
  assert.equal(gpsDroneView({ ...d, lastSeen: "2026-11-11T13:00:00Z" }, 0, true).state, "offline");
  assert.equal(gpsDroneView({ ...d, latest: { ...d.latest, gpsTimestamp: "2026-11-11T11:59:00Z" } }, 0, true).fresh, false);
});
