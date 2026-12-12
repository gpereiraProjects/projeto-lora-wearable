import test from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../domain/engine.js";
import { Store } from "../persistence/store.js";
import { technicianDeletion } from "./deleteTechnician.js";
import { Auth } from "./auth.js";

test("purge removes owned history and data while preserving another wearer on the same physical device", () => {
  const engine = new Engine();
  engine.technicians = [{ id: "a", deviceId: "real", assignedAt: "2026-01-01T00:00:00Z" }, { id: "b" }];
  engine.devices = [{ id: "real", source: "real", devEui: "0011223344556677", latest: { timestamp: "2026-01-03T00:00:00Z" } }];
  engine.sessions = [
    { id: "work-a", technicianId: "a", deviceId: "real", startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-02T00:00:00Z" },
    { id: "work-b", technicianId: "b", deviceId: "real", startedAt: "2026-01-03T00:00:00Z", endedAt: null },
  ];
  engine.telemetry = [{ id: "old", deviceId: "real", timestamp: "2026-01-01T12:00:00Z" }, { id: "new", deviceId: "real", timestamp: "2026-01-03T12:00:00Z" }];
  engine.alerts = [{ id: "alert-a", sessionId: "work-a", events: [{ detail: "private" }] }, { id: "alert-b", sessionId: "work-b" }];
  engine.deviceRequests = [{ incidentId: "alert-a" }, { incidentId: "alert-b" }];
  engine.enterpriseSimulation = { jobs: [{ workId: "work-a" }, { workId: "work-b" }] };
  const result = technicianDeletion(engine, "a");
  assert.equal(result.summary.devicesReleased, 0);
  assert.equal(engine.devices[0].latest.timestamp, "2026-01-03T00:00:00Z");
  assert.deepEqual(engine.telemetry.map((item) => item.id), ["new"]);
  assert.deepEqual(engine.alerts.map((item) => item.id), ["alert-b"]);
  assert.deepEqual(engine.deviceRequests, [{ incidentId: "alert-b" }]);
  assert.deepEqual(engine.enterpriseSimulation.jobs, [{ workId: "work-b" }]);
  assert.throws(() => technicianDeletion(engine, "a"), { status: 404 });
});

test("revoked account cannot authenticate or resolve existing tokens", () => {
  const auth = new Auth([{ id: "a", name: "Ana", email: "ana@example.org" }], "test-password");
  const session = auth.login("ana@example.org", "test-password");
  auth.revokeTechnician("a");
  assert.equal(auth.resolve(`guardian_session=${session.token}`), null);
  assert.equal(auth.login("ana@example.org", "test-password"), null);
  assert.ok(auth.login("operador@guardian.local", "test-password"));
});

test("deleting last technician stays deleted after restoring and seeding", () => {
  const engine = new Engine();
  engine.technicians = [{ id: "last", name: "Last" }];
  technicianDeletion(engine, "last");
  const restarted = new Engine();
  restarted.restore(structuredClone(engine.snapshot()));
  restarted.seed();
  assert.deepEqual(restarted.technicians, []);
});

test("Postgres deletion removes foreign-key children before user and rolls back any failed write", async () => {
  for (const fail of [false, true]) {
    const calls = [];
    const store = new Store(true);
    store.pool = { connect: async () => ({ release() {}, query: async (sql) => {
      calls.push(sql);
      if (fail && sql.startsWith("INSERT INTO guardian_state")) throw new Error("write failed");
      return { rows: [{ id: "target" }], rowCount: 2 };
    } }) };
    const engine = new Engine();
    const deletion = { id: "target", runIds: [], summary: {} };
    if (fail) await assert.rejects(store.save(engine.snapshot(), [], [], deletion), /write failed/);
    else await store.save(engine.snapshot(), [], [], deletion);
    assert.equal(calls[0], "BEGIN");
    assert.ok(calls.findIndex((sql) => sql.startsWith("DELETE FROM work_sessions")) < calls.findIndex((sql) => sql.startsWith("DELETE FROM users")));
    assert.equal(calls.at(-1), fail ? "ROLLBACK" : "COMMIT");
    assert.ok(!calls.some((sql) => sql.startsWith("DELETE FROM devices")));
  }
});
