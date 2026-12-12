import test from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../domain/engine.js";
import { Store } from "../persistence/store.js";
import { deviceDeletion } from "./deleteDevice.js";
import { tickEnterpriseSimulation } from "../simulation/enterpriseSimulation.js";

test("device purge preserves technicians and work, detaches linked alerts, removes exclusive records and simulator jobs", () => {
  const engine = new Engine();
  engine.technicians = [{ id: "tech", deviceId: "wearable" }];
  engine.devices = [{ id: "wearable", source: "simulated", simulationRunId: "run" }, { id: "other" }];
  engine.sessions = [{ id: "work", technicianId: "tech", deviceId: "wearable", version: 1, endedAt: null,
    events: [{ kind: "start" }, { kind: "device-associated" }], endPosition: { latitude: 40 } }];
  engine.alerts = [{ id: "linked", deviceId: "wearable", sessionId: "work", events: [{ kind: "ack" }], devEui: "ABC" },
    { id: "exclusive", deviceId: "wearable" }, { id: "other-alert", deviceId: "other" }];
  engine.telemetry = [{ id: "reading", deviceId: "wearable" }, { id: "other-reading", deviceId: "other" }];
  engine.deviceRequests = [{ deviceId: "wearable", incidentId: "linked" }];
  engine.enterpriseSimulation = { id: "run", endedAt: null, jobs: [{ deviceId: "wearable", workId: "work" }] };
  engine.seenEventKeys = ["simulated:wearable:1:manual_sos", "simulated:other:1:manual_sos"];
  const result = deviceDeletion(engine, "wearable");
  assert.equal(engine.technicians.length, 1);
  assert.equal(engine.technicians[0].deviceId, null);
  assert.equal(engine.sessions[0].deviceId, null);
  assert.equal(engine.sessions[0].version, 2);
  assert.deepEqual(engine.sessions[0].events, [{ kind: "start" }]);
  assert.deepEqual(engine.alerts.map((item) => item.id), ["linked", "other-alert"]);
  assert.equal(engine.alerts[0].deviceId, null);
  assert.deepEqual(engine.alerts[0].events, [{ kind: "ack" }]);
  assert.deepEqual(engine.telemetry, [{ id: "other-reading", deviceId: "other" }]);
  assert.deepEqual(engine.deviceRequests, []);
  assert.deepEqual(engine.seenEventKeys, ["simulated:other:1:manual_sos"]);
  assert.deepEqual(result.removedAlertIds, ["exclusive"]);
  assert.doesNotThrow(() => tickEnterpriseSimulation(engine));
  assert.throws(() => deviceDeletion(engine, "wearable"), { status: 404 });
});

test("device deletion detaches SQL foreign keys before DELETE and rolls back failed snapshot writes", async () => {
  for (const fail of [false, true]) {
    const calls = [];
    const store = new Store(true);
    store.pool = { connect: async () => ({ release() {}, query: async (sql) => {
      calls.push(sql);
      if (fail && sql.startsWith("INSERT INTO guardian_state")) throw new Error("failed write");
      return { rows: [{ id: "device" }], rowCount: 7 };
    } }) };
    const deletion = { kind: "device", id: "device", runIds: [], summary: {} };
    if (fail) await assert.rejects(store.save(new Engine().snapshot(), [], [], deletion), /failed write/);
    else await store.save(new Engine().snapshot(), [], [], deletion);
    assert.equal(calls[0], "BEGIN");
    assert.ok(calls.findIndex((sql) => sql.startsWith("UPDATE work_sessions")) < calls.findIndex((sql) => sql.startsWith("DELETE FROM devices")));
    assert.equal(calls.at(-1), fail ? "ROLLBACK" : "COMMIT");
    assert.ok(!calls.some((sql) => sql.startsWith("DELETE FROM users") || sql.startsWith("DELETE FROM work_sessions")));
    assert.equal(deletion.summary.telemetry, 7);
  }
});
