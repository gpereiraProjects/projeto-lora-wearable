import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { Store } from "../src/persistence/store.js";
import { Engine } from "../src/domain/engine.js";
import { telemetrySchema } from "../src/domain/contracts.js";
import { PostgresAuth } from "../src/http/auth.js";
import { createApplication } from "../src/http/app.js";
import { deleteEnterpriseSimulation, startEnterpriseSimulation, stopEnterpriseSimulation } from "../src/simulation/enterpriseSimulation.js";
import { recoverFinishedSimulations, simulationReport } from "../src/simulation/simulationReport.js";
const adminUrl =
  process.env.POSTGRES_TEST_URL ??
  "postgres://guardian:CHANGE_ME_DEV_ONLY@localhost:55432/guardian";
const admin = new pg.Client({
  connectionString: adminUrl,
  connectionTimeoutMillis: 5000,
});
const dbName = "guardian_test_" + randomUUID().replaceAll("-", "");
if (!/^guardian_test_[a-f0-9]{32}$/.test(dbName))
  throw new Error("Nome de teste inválido");
await admin.connect();
let first, second, runtime;
try {
  await admin.query('CREATE DATABASE "' + dbName + '"');
  const testUrl = new URL(adminUrl);
  testUrl.pathname = "/" + dbName;
  process.env.DATABASE_URL = testUrl.toString();
  first = new Store(false);
  assert.equal(await first.init(), null);
  const e = new Engine("postgres");
  e.seed();
  const technician = e.technicians[0];
  const wearable = e.registerDevice(
    { id: "REAL-1", name: "Wearable de ensaio", source: "real", devEui: "0102030405060708" },
    "Teste PostgreSQL",
  );
  e.assignDevice(technician.id, wearable.id);
  e.startSession(technician.id, {
    operationId: randomUUID(),
    task: "height",
    site: "Ensaio de persistência",
    durationMinutes: 60,
  });
  e.ingest(
    telemetrySchema.parse({
      id: randomUUID(),
      deviceId: technician.deviceId,
      timestamp: new Date().toISOString(),
      rssi: -80,
      fall: true,
      gps: {
        fix: true,
        latitude: 38.72,
        longitude: -9.14,
        capturedAt: new Date().toISOString(),
      },
    }),
  );
  e.confirm(technician.deviceId);
  e.ingest(
    telemetrySchema.parse({
      id: randomUUID(),
      deviceId: technician.deviceId,
      timestamp: new Date().toISOString(),
      rssi: -80,
      gps: { fix: false, capturedAt: new Date().toISOString() },
    }),
  );
  e.tick();
  await first.pool.query("INSERT INTO guardian_state (id, data) VALUES (1, $1)", [JSON.stringify(e.snapshot())]);
  assert.deepEqual(await first.init(), e.snapshot());
  const oldDefault = {
    id: "GUARDIAN-001", name: "LILYGO real · montagem por definir", source: "real",
    lastSeen: null, latest: null, faults: [],
  };
  e.devices.push(oldDefault);
  const oldSimulated = e.registerDevice({
    id: "GUARDIAN-002", name: "Dispositivo simulado 1", source: "simulated",
  }, "Teste PostgreSQL");
  delete oldSimulated.identityHistory;
  e.simulateEvent(oldSimulated.id, { event_type: "heartbeat" });
  await first.save(e.snapshot());
  e.restore(await first.init());
  assert.ok(e.devices.some((device) => device.id === oldDefault.id));
  const unusedDefaults = e.seed();
  assert.deepEqual(unusedDefaults.map((device) => device.id), [oldDefault.id, oldSimulated.id]);
  await first.save(e.snapshot(), unusedDefaults);
  assert.equal((await first.pool.query("SELECT 1 FROM devices WHERE id = ANY($1::text[])", [[oldDefault.id, oldSimulated.id]])).rowCount, 0);
  assert.equal((await first.pool.query("SELECT 1 FROM telemetry WHERE device_id = $1", [oldSimulated.id])).rowCount, 1);
  second = new Store(false);
  const saved = await second.init();
  assert.deepEqual(saved, e.snapshot());
  assert.equal(
    Number(
      (await second.pool.query("SELECT count(*) AS count FROM telemetry WHERE device_id <> $1", [oldSimulated.id]))
        .rows[0].count,
    ),
    e.telemetry.length,
  );
  const restored = new Engine("postgres");
  restored.restore(saved);
  assert.equal(restored.alerts[0].status, "responded");
  assert.equal(restored.sessions[0].site, "Ensaio de persistência");
  assert.equal(
    restored.devices.find((d) => d.id === technician.deviceId)?.lastGpsFix
      ?.latitude,
    38.72,
  );
  assert.equal(
    restored.devices.find((d) => d.id === technician.deviceId)?.gpsReport?.fix,
    false,
  );
  assert.equal(restored.alerts[0].location?.source, "device");
  restored.updateSession(technician.id, restored.sessions[0].id, {
    operationId: randomUUID(), expectedVersion: restored.sessions[0].version, action: "finish",
  });
  const customTask = restored.addTask("Inspeção de equipamento");
  await second.save(restored.snapshot());
  assert.deepEqual((await first.init()).tasks.find((task) => task.id === customTask.id), customTask);

  const password = randomUUID();
  const email = "campo@example.test";
  restored.technicians = await second.technicians();
  const auth = new PostgresAuth(second.pool);
  const operator = await auth.createAccount({ name: "Operador de ensaio", email: "operador@example.test", role: "operator", password });
  runtime = createApplication(restored, second, auth);
  await new Promise(resolve => runtime.server.listen(0, "127.0.0.1", resolve));
  const api = "http://127.0.0.1:" + runtime.server.address().port + "/api/";
  const post = (path, body, cookie = "") => fetch(api + path, {
    method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body),
  });
  const operatorLogin = await post("auth/login", { email: operator.email, password });
  assert.equal(operatorLogin.status, 200);
  const operatorCookie = operatorLogin.headers.get("set-cookie").split(";")[0];
  const result = await post("technicians", { name: "Técnico de ensaio", email, password }, operatorCookie);
  assert.equal(result.status, 201);
  const { id: technicianId } = await result.json();
  assert.ok((await first.technicians()).some((account) => account.id === technicianId));
  assert.equal((await new PostgresAuth(first.pool).login(email, password)).user.technicianId, technicianId);
  assert.equal((await post("technicians", { name: "Duplicado", email, password }, operatorCookie)).status, 409);
  assert.equal(await auth.login(email, "incorrect"), null);
  assert.equal(await auth.login(technician.email, password), null);
  const activation = await post("technicians", { name: technician.name, email: technician.email, password }, operatorCookie);
  assert.equal(activation.status, 201);
  assert.equal((await activation.json()).id, technician.id);
  const login = await post("auth/login", { email, password });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const work = {
    operationId: randomUUID(), task: customTask.id, site: "Local marcado no mapa",
    durationMinutes: 1,
  };
  assert.equal((await post("work/start", work, cookie)).status, 400);
  const started = await post("work/start", { ...work, plannedLocation: { latitude: 38.7223, longitude: -9.1393 } }, cookie);
  assert.equal(started.status, 200);
  const { id } = await started.json();
  const { rows: [pending] } = await second.pool.query(
    "SELECT device_id, task_id, planned_latitude, planned_longitude FROM work_sessions WHERE id = $1", [id],
  );
  assert.deepEqual(pending, { device_id: null, task_id: customTask.id, planned_latitude: 38.7223, planned_longitude: -9.1393 });
  const updated = await first.init();
  assert.equal(updated.sessions.find(item => item.id === id).associationStatus, "pending");
  const deadline = Date.parse(updated.sessions.find(item => item.id === id).expectedEndAt);
  await runtime.change(() => restored.checkWorkDeadlines(deadline));
  assert.equal((await first.init()).alerts.find(item => item.sessionId === id).kind, "overdue");
  assert.equal(restored.checkWorkDeadlines(deadline + 3000), false);
  const heartbeat = "010400030000000000000000024edafcff748b9c48480200";
  await runtime.ingestTtnUplink({
    end_device_ids: { dev_eui: "0102030405060708" },
    uplink_message: { f_port: 3, frm_payload: Buffer.from(heartbeat, "hex").toString("base64") },
  });
  await runtime.change(() => restored.associateWearables(Date.now() + 15000));
  assert.equal((await first.init()).sessions.find(item => item.id === id).deviceId, technician.deviceId);
  const run = startEnterpriseSimulation(restored, "Teste PostgreSQL", Date.now(), () => 0);
  const simulatedWork = restored.sessions.find((item) => item.simulationRunId === run.id);
  await second.save(restored.snapshot());
  assert.equal((await second.pool.query("SELECT 1 FROM telemetry WHERE device_id = $1", [simulatedWork.deviceId])).rowCount, 1);
  assert.equal((await second.pool.query("SELECT 1 FROM users WHERE id = $1", [simulatedWork.technicianId])).rowCount, 1);
  stopEnterpriseSimulation(restored, run.id);
  const workbook = simulationReport(restored, run.id, await second.simulationTelemetry(run.id));
  const endedAt = restored.enterpriseSimulation.endedAt;
  deleteEnterpriseSimulation(restored, run.id);
  restored.lastSimulationReportId = run.id;
  await second.save(restored.snapshot(), [], [{ id: run.id, workbook, endedAt }]);
  assert.deepEqual(await first.simulationReport(run.id), workbook);
  assert.equal((await second.pool.query("SELECT 1 FROM telemetry WHERE device_id = $1", [simulatedWork.deviceId])).rowCount, 0);
  assert.equal((await second.pool.query("SELECT 1 FROM users WHERE id = $1", [simulatedWork.technicianId])).rowCount, 0);
  const afterCleanup = await first.init();
  assert.equal(afterCleanup.enterpriseSimulation, null);
  assert.equal(afterCleanup.lastSimulationReportId, run.id);
  assert.equal(afterCleanup.sessions.some((item) => item.simulationRunId === run.id), false);
  assert.equal(afterCleanup.devices.some((item) => item.simulationRunId === run.id), false);
  assert.equal(afterCleanup.sessions.find((item) => item.id === id).deviceId, technician.deviceId);
  const legacy = startEnterpriseSimulation(restored, "Teste PostgreSQL", Date.now(), () => 0);
  stopEnterpriseSimulation(restored, legacy.id);
  // Older versions could clear the active label while leaving normalized rows behind.
  restored.enterpriseSimulation = null;
  await second.save(restored.snapshot());
  const restarted = new Engine("postgres");
  restarted.restore(await first.init());
  const recoveredReports = await recoverFinishedSimulations(restarted, first);
  await first.save(restarted.snapshot(), [], recoveredReports);
  const afterRecovery = await second.init();
  assert.equal(afterRecovery.devices.some((item) => item.simulationRunId === legacy.id), false);
  assert.equal(afterRecovery.sessions.some((item) => item.simulationRunId === legacy.id), false);
  assert.equal(afterRecovery.telemetry.some((item) => item.deviceId.startsWith(`SIM-${legacy.id}-`)), false);
  assert.equal((await second.simulationReport(legacy.id)).subarray(0, 2).toString(), "PK");
  await assert.rejects(second.pool.query(
    `INSERT INTO work_sessions (id, technician_id, started_at, expected_end_at, display_order, details)
     VALUES ($1, $2, now(), now(), 0, '{}')`, [randomUUID(), technicianId],
  ), { code: "23505", constraint: "work_sessions_active_technician" });
  await assert.rejects(second.pool.query(
    `INSERT INTO work_sessions (id, technician_id, device_id, started_at, expected_end_at, display_order, details)
     VALUES ($1, $2, $3, now(), now(), 0, '{}')`, [randomUUID(), technician.id, technician.deviceId],
  ), { code: "23505", constraint: "work_sessions_active_device" });
  console.log("PASS PostgreSQL: migração, login persistente, associação GPS e alerta de atraso.");
  console.log(
    "PASS PostgreSQL: sessões, incidentes, respostas e arquivo de telemetria recuperados numa nova ligação.",
  );
} finally {
  if (runtime) {
    runtime.closeSockets();
    await new Promise(resolve => runtime.server.close(resolve));
  }
  await first?.pool?.end();
  await second?.pool?.end();
  await admin.query('DROP DATABASE IF EXISTS "' + dbName + '"');
  await admin.end();
}
