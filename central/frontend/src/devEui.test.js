import assert from "node:assert/strict";
import test from "node:test";
import { normalizeDevEui } from "./devEui.js";

test("DevEUI accepts spaces and hyphens, normalizes uppercase, rejects other characters", () => {
  assert.deepEqual(normalizeDevEui(" 70 b3-d5 7e-d0 00 12 34 "), { value: "70B3D57ED0001234", error: "" });
  for (const invalid of ["", "70B3D57ED000123", "70B3D57ED00012345", "70B3:D57ED0001234", "70B3D57ED000123G"]) {
    assert.ok(normalizeDevEui(invalid).error, invalid);
  }
});
