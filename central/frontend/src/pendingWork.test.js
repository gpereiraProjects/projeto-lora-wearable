import assert from "node:assert/strict";
import test from "node:test";
import { pendingWorkLabel, pendingWorkState } from "./pendingWork.js";

test("identifies each queued work action with its relevant detail", () => {
  const tasks = [{ id: "t1", name: "Inspeção" }];
  assert.equal(pendingWorkLabel({ path: "work/start", body: { site: "Poste 12", task: "t1", durationMinutes: 45 } }, tasks),
    "Iniciar trabalho em Poste 12 (Inspeção, 45 min)");
  assert.equal(pendingWorkLabel({ body: { action: "finish" } }), "Terminar o trabalho");
  assert.equal(pendingWorkLabel({ body: { action: "extend", minutes: 30 } }), "Prolongar o trabalho por 30 minutos");
  assert.equal(pendingWorkLabel({ body: { action: "task", task: "t1" } }, tasks), "Mudar o tipo de trabalho para Inspeção");
  assert.equal(pendingWorkLabel({ body: { action: "location" } }), "Alterar a localização do trabalho (ação de uma versão anterior)");
});

test("reconciliation recognizes only the exact operation id, including ended sessions", () => {
  const sessions = [
    { id: "a", version: 3, endedAt: "2026-12-04T12:00:00Z", events: [{ id: "op-1" }] },
    { id: "b", version: 1, endedAt: null, events: [{ id: "op-2" }] },
  ];
  assert.equal(pendingWorkState({ path: "work/a/action", body: { operationId: "op-1" } }, sessions).applied.id, "a");
  const notApplied = pendingWorkState({ path: "work/a/action", body: { operationId: "op-3" } }, sessions);
  assert.equal(notApplied.applied, null);
  assert.equal(notApplied.target.id, "a");
  assert.equal(notApplied.active.id, "b");
});
