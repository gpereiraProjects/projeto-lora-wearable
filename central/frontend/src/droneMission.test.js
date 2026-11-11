import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceMeters } from './droneMission.js';
test('mission distances reject missing/invalid coordinates and distinguish the 500m boundary', () => {
  const origin = {latitude:40, longitude:-8};
  assert.equal(distanceMeters(null, origin), null);
  assert.equal(distanceMeters(origin, {latitude:NaN, longitude:-8}), null);
  assert.equal(distanceMeters(origin, {latitude:91, longitude:0}), null);
  assert.equal(distanceMeters(origin, origin), 0);
  assert.ok(distanceMeters(origin, {latitude:40.004, longitude:-8}) < 500);
  assert.ok(distanceMeters(origin, {latitude:40.005, longitude:-8}) > 500);
  assert.ok(Math.abs(distanceMeters({latitude:0,longitude:179.999}, {latitude:0,longitude:-179.999}) - 222.39) < 1);
});
