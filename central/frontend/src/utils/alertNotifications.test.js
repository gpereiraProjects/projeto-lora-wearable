import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dismissNotice,
  initialNotices,
  nextNotice,
  receiveAlerts,
} from "./alertNotifications.js";
function alert(id, overrides = {}) {
  return {
    id,
    deviceId: "D-1",
    kind: "fall",
    createdAt: "2026-11-04T12:00:00.000Z",
    resolvedAt: null,
    acknowledged: false,
    status: "awaiting-confirmation",
    sessionId: null,
    task: null,
    deadlineAt: null,
    responseAt: null,
    acknowledgedBy: null,
    outcome: null,
    events: [],
    ...overrides,
  };
}
test("apresenta novos alertas e incidentes pendentes, sem repetir os já assumidos na entrada", () => {
  const state = receiveAlerts(initialNotices(), [
    alert("A"),
    alert("B", { acknowledged: true }),
    alert("C", { status: "closed", resolvedAt: "2026-11-04T12:01:00.000Z" }),
  ]);
  assert.deepEqual(
    state.pending.map((n) => n.id),
    ["A"],
  );
});
test("dispensar só o aviso não volta a abrir em cada leitura; escalada volta a avisar uma vez", () => {
  const a = alert("A");
  let state = receiveAlerts(initialNotices(), [a]);
  state = dismissNotice(state, "A");
  state = receiveAlerts(state, [{ ...a }]);
  state = receiveAlerts(state, [{ ...a, status: "responded" }]);
  assert.equal(state.pending.length, 0);
  state = receiveAlerts(state, [{ ...a, status: "emergency" }]);
  assert.deepEqual(state.pending, [{ id: "A", escalated: true }]);
  state = receiveAlerts(state, [{ ...a, status: "emergency" }]);
  assert.equal(state.pending.length, 1);
  state = dismissNotice(state, "A");
  state = receiveAlerts(state, [{ ...a, status: "emergency" }]);
  assert.equal(state.pending.length, 0);
  assert.equal(a.acknowledged, false);
  assert.equal(a.resolvedAt, null);
});
test("emergências têm prioridade sem perder avisos simultâneos", () => {
  const alerts = [
    alert("A", { status: "warning" }),
    alert("B", { status: "emergency", kind: "sos" }),
    alert("C", { status: "warning" }),
  ];
  let state = receiveAlerts(initialNotices(), alerts);
  assert.equal(nextNotice(state, alerts)?.id, "B");
  state = dismissNotice(state, "B");
  assert.equal(nextNotice(state, alerts)?.id, "A");
  assert.equal(state.pending.length, 2);
});
test("remove avisos encerrados por outro operador e não os apresenta novamente", () => {
  const a = alert("A");
  let state = receiveAlerts(initialNotices(), [a]);
  const closed = {
    ...a,
    status: "closed",
    resolvedAt: "2026-11-04T12:01:00.000Z",
  };
  state = receiveAlerts(state, [closed]);
  assert.equal(state.pending.length, 0);
  assert.equal(nextNotice(state, [closed]), undefined);
});
test("escalada de um incidente já assumido também interrompe o operador", () => {
  const a = alert("A", { acknowledged: true });
  let state = receiveAlerts(initialNotices(), [a]);
  assert.equal(state.pending.length, 0);
  state = receiveAlerts(state, [{ ...a, status: "emergency" }]);
  assert.equal(state.pending[0]?.escalated, true);
});
