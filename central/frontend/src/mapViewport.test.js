import test from "node:test";
import assert from "node:assert/strict";
import { mapPositions, mapViewPlan, PORTUGAL_BOUNDS } from "./mapViewport.js";
const a = { device: { id: "A" }, point: [40.66, -7.91] };
const b = { device: { id: "B" }, point: [38.72, -9.14] };

test("no fix frames mainland Portugal; the first valid reading changes to a detailed point", () => {
  const empty = mapViewPlan(null, [], null, 0);
  assert.equal(empty.target.kind, "portugal");
  assert.deepEqual(PORTUGAL_BOUNDS, [[36.95, -9.55], [42.15, -6.15]]);
  assert.deepEqual(mapViewPlan(empty.state, [a], null, 0).target, { kind: "point", point: a.point });
});
test("multiple positions frame the set; a deliberate selection focuses the selected wearable", () => {
  const initial = mapViewPlan(null, [a, b], null, 0);
  assert.equal(initial.target.kind, "bounds");
  const selected = mapViewPlan(initial.state, [a, b], "B", 1);
  assert.deepEqual(selected.target, { kind: "point", point: b.point });
  assert.equal(mapViewPlan(selected.state, [a, b], "B", 2).target.kind, "point");
});
test("unchanged readings and ordering preserve manual navigation; losing all fixes restores Portugal", () => {
  const initial = mapViewPlan(null, [a, b], null, 0);
  assert.equal(mapViewPlan(initial.state, [b, a], null, 0).target, null);
  assert.equal(mapViewPlan(initial.state, [], null, 0).target.kind, "portugal");
  assert.equal(mapViewPlan(initial.state, [a, b], "missing", 1).target, null);
});
test("invalid/latest failed fixes are excluded, including zero/NaN/out-of-range checks", () => {
  const devices = [{ id: "A" }];
  const event = { deviceId: "A", gps_valid: true, latitude: 0, longitude: 0, received_at: "2026-12-05T12:00:00Z" };
  assert.deepEqual(mapPositions(devices, [event])[0].point, [0, 0]);
  for (const update of [{ gps_valid: false }, { latitude: NaN }, { longitude: 181 }]) {
    assert.equal(mapPositions(devices, [event, { ...event, ...update, received_at: "2026-12-05T12:01:00Z" }]).length, 0);
  }
});
