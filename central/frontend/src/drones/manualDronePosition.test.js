import assert from "node:assert/strict";
import test from "node:test";
import { initialManualDronePosition as initial, manualDroneGpsView as view, reduceManualDronePosition as reduce } from "./manualDronePosition.js";

const hardwarePosition = Object.freeze({ latitude: 38.73, longitude: -9.14 });
const stale = Object.freeze({ position: hardwarePosition, fresh: false });
const manualPosition = { latitude: 39.55, longitude: -8 };
const select = () => reduce(reduce(initial, { type: "start", gpsFresh: false }), { type: "select", position: manualPosition, gpsFresh: false });

test("stale or absent ESP32 fixes allow local selection, while a current valid fix prevents it", () => {
  for (const hardware of [stale, { position: null, fresh: false }]) {
    const selecting = reduce(initial, { type: "start", gpsFresh: hardware.fresh });
    assert.equal(view(hardware, selecting).selecting, true);
    assert.equal(view(hardware, reduce(selecting, { type: "cancel" })).selecting, false);
  }
  const fresh = { position: hardwarePosition, fresh: true };
  assert.equal(reduce(initial, { type: "start", gpsFresh: fresh.fresh }), initial);
  assert.equal(view(fresh, { ...initial, selecting: true }).selecting, false);
});

test("selecting a map point overrides only the displayed position and leaves hardware telemetry untouched", () => {
  const selected = select();
  const gps = view(stale, selected);
  assert.deepEqual(gps, { position: manualPosition, fresh: false, manual: true, selecting: false });
  assert.notEqual(selected.position, manualPosition);
  assert.deepEqual(stale, { position: hardwarePosition, fresh: false });
  assert.equal(view(stale, initial).position, hardwarePosition);
});

test("altering can be cancelled without losing the override; clearing restores the last ESP32 reading", () => {
  const selected = select();
  const changing = reduce(selected, { type: "start", gpsFresh: false });
  assert.equal(view(stale, changing).manual, true);
  const cancelled = reduce(changing, { type: "cancel" });
  assert.deepEqual(cancelled, selected);
  const cleared = reduce(cancelled, { type: "clear" });
  assert.deepEqual(view(stale, cleared), { position: hardwarePosition, fresh: false, manual: false, selecting: false });
  assert.equal(view({ position: null, fresh: false }, cleared).position, null);
});

test("a valid current hardware fix immediately wins, clears selection, and the override never reappears after expiry", () => {
  const selected = reduce(select(), { type: "start", gpsFresh: false });
  const fresh = { position: { latitude: 38.8, longitude: -9 }, fresh: true };
  assert.deepEqual(view(fresh, selected), { ...fresh, manual: false, selecting: false });
  const reset = reduce(selected, { type: "hardware-fix" });
  assert.equal(reset.position, null);
  assert.equal(reset.selecting, false);
  assert.deepEqual(view({ ...fresh, fresh: false }, reset), { position: fresh.position, fresh: false, manual: false, selecting: false });
  // A stale event from an old selection cannot restore the cleared position.
  assert.equal(reduce(reset, { type: "select", position: manualPosition, gpsFresh: false }), reset);
});

test("invalid coordinates and selections outside selection mode cannot activate an override", () => {
  assert.equal(reduce(initial, { type: "select", position: manualPosition }), initial);
  const selecting = reduce(initial, { type: "start" });
  for (const position of [null, { latitude: NaN, longitude: 0 }, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: 181 }]) {
    assert.equal(reduce(selecting, { type: "select", position, gpsFresh: false }), selecting);
  }
  assert.equal(reduce(selecting, { type: "select", position: manualPosition, gpsFresh: true }), selecting);
  assert.equal(view({ position: null, fresh: true }, select()).manual, true);
});
