import assert from "node:assert/strict";
import test from "node:test";
import { readOperatorView, saveOperatorView } from "./operatorView.js";

test("restores a valid operator section and selected device per user", () => {
  const data = new Map();
  const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  saveOperatorView(storage, "operator-1", { page: "Monitorização", deviceId: "wearable-2" });
  assert.deepEqual(readOperatorView(storage, "operator-1", ["Visão geral", "Monitorização"]),
    { page: "Monitorização", deviceId: "wearable-2" });
  assert.deepEqual(readOperatorView(storage, "operator-2", ["Visão geral", "Monitorização"]),
    { page: "Visão geral", deviceId: "" });
});

test("invalid saved pages and malformed storage fall back safely", () => {
  const storage = { getItem: () => '{"page":"Inexistente","deviceId":4}' };
  assert.deepEqual(readOperatorView(storage, "user", ["Visão geral"]), { page: "Visão geral", deviceId: "" });
  assert.deepEqual(readOperatorView({ getItem: () => "{" }, "user", ["Visão geral"]), { page: "Visão geral", deviceId: "" });
});
