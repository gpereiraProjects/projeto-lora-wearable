import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { Engine } from "../domain/engine.js";
import {
  deleteEnterpriseSimulation, drawScenario, forceSimulationEvent, recordSimulationObservations,
  simulationJobForDevice, startEnterpriseSimulation, stopEnterpriseSimulation, tickEnterpriseSimulation,
} from "./enterpriseSimulation.js";
import { recoverFinishedSimulations, simulationReport } from "./simulationReport.js";
import { Store } from "../persistence/store.js";
import { userSnapshot } from "../http/app.js";

const start = Date.parse("2026-11-28T10:00:00Z");
const minute = 60_000;
const scenarios = ["fall", "cardiac", "both", "packet-loss", "disconnection", "normal"];

function scenarioFixture() {
  const engine = new Engine();
  engine.seed();
  const real = engine.registerDevice({ id: "REAL-1", name: "Wearable real", source: "real", devEui: "1020304050607080" }, "Teste");
  const draws = [0];
  for (let i = 0; i < 50; i++) {
    const scenario = [0.01, 0.16, 0.26, 0.31, 0.41][i] ?? 0.9;
    draws.push(0, 0.4, 0.3, 0.5, 0.4, 0, scenario);
    if (scenario < 0.45) draws.push(0);
  }
  const run = startEnterpriseSimulation(engine, "Teste", start, () => draws.shift());
  return { engine, run, real };
}

test("sorteio usa categorias mutuamente exclusivas com as probabilidades acordadas", () => {
  const outcomes = Array.from({ length: 100 }, (_, i) => drawScenario(() => (i + 0.5) / 100));
  assert.deepEqual(scenarios.map((scenario) => outcomes.filter((item) => item === scenario).length), [15, 10, 5, 10, 5, 55]);
});

test("50 trabalhos têm técnicos individuais, wearables e mensagens no fluxo habitual", () => {
  const { engine, run, real } = scenarioFixture();
  assert.equal(run.jobs, 50);
  assert.equal(new Set(engine.technicians.filter((tech) => tech.simulationRunId === run.id).map((tech) => tech.name)).size, 50);
  assert.ok(engine.sessions.every((work) => work.deviceSource === "simulated" && work.deviceId && work.plannedLocation));
  assert.equal(engine.telemetry.length, 50);
  assert.equal(real.lastSeen, null);
  const { id: _id, timestamp: _timestamp, protocol: _protocol, ...heartbeat } = engine.telemetry[0];
  engine.ingestWearable({ ...heartbeat, source: "real", deviceId: real.id, devEui: real.devEui }, start);
  assert.equal(real.lastSeen, new Date(start).toISOString());
  assert.equal(engine.enterpriseSimulation.jobs.reduce((sum, job) => sum + job.heartbeats, 0), 50);
  assert.throws(() => startEnterpriseSimulation(engine, "Teste", start), { status: 409 });
  assert.throws(() => engine.simulateEvent(engine.sessions[0].deviceId, { event_type: "heartbeat" }), /simulado/);
  const operator = userSnapshot(engine.snapshot(), { role: "operator" });
  assert.equal(operator.enterpriseSimulation.jobs, 50);
  const technician = userSnapshot(engine.snapshot(), { role: "technician", technicianId: engine.technicians[0].id });
  assert.equal(technician.enterpriseSimulation, undefined);
  assert.equal(technician.sessions.length, 0);
});

test("emergências, perda de um pacote e desconexão seguem a cadência de cinco minutos", () => {
  const { engine, run } = scenarioFixture();
  tickEnterpriseSimulation(engine, start + minute);
  const [fall, cardiac, both, loss, disconnected, normal] = engine.enterpriseSimulation.jobs;
  assert.deepEqual([fall, cardiac, both, loss, disconnected, normal].map((item) => item.scenario), scenarios);
  assert.equal(engine.alerts.length, 3);
  const combined = engine.alerts.find((alert) => alert.id === both.alertId);
  assert.ok(combined.fall_detected && combined.cardiac_change_detected && combined.technicianId && combined.sessionId);
  assert.equal(combined.simulationRunId, run.id);
  assert.equal(recordSimulationObservations(engine, run.id, [combined.id], start + minute + 800), true);
  assert.equal(recordSimulationObservations(engine, run.id, [combined.id], start + minute + 900), false);
  assert.equal(both.observedAt - both.executedAt, 800);

  tickEnterpriseSimulation(engine, start + 5 * minute);
  assert.equal(normal.heartbeats, 2);
  assert.equal(loss.heartbeats, 1);
  assert.equal(loss.omitted, 1);
  assert.equal(disconnected.heartbeats, 1);
  assert.equal(both.suspended, 1);
  tickEnterpriseSimulation(engine, start + 10 * minute);
  assert.equal(loss.heartbeats, 2);
  assert.equal(loss.omitted, 1);
  assert.equal(disconnected.contactWarningAt, undefined);
  tickEnterpriseSimulation(engine, start + 11 * minute + 1);
  assert.equal(disconnected.contactWarningAt - disconnected.lastHeartbeatAt, 11 * minute + 1);
});

test("o operador controla wearables do ensaio e o agendamento continua durante uma emergência forçada", () => {
  const { engine, run, real } = scenarioFixture();
  const [fall, cardiac, , , , normal] = engine.enterpriseSimulation.jobs;
  const device = engine.devices.find((item) => item.id === normal.deviceId);
  assert.throws(() => forceSimulationEvent(engine, real.id, { event_type: "manual_sos" }), /simulado/);
  engine.configureSimulation(device.id, {
    ...device.simulation, gps_valid: false, bpm_valid: false, paused: true,
  }, simulationJobForDevice(engine, device.id).runId);
  const at = start + 100;
  const heartbeat = forceSimulationEvent(engine, device.id, { event_type: "heartbeat" }, at);
  assert.equal(heartbeat.gps_valid, false);
  assert.equal(heartbeat.bpm_valid, false);
  assert.equal(normal.forcedHeartbeats, 1);

  forceSimulationEvent(engine, fall.deviceId, { event_type: "manual_sos" }, at);
  const [forced] = fall.forcedIncidents;
  const alert = engine.alerts.find((item) => item.id === forced.alertId);
  assert.equal(alert.kind, "manual_sos");
  assert.equal(alert.simulationRunId, run.id);
  assert.equal(alert.sessionId, fall.workId);
  assert.equal(recordSimulationObservations(engine, run.id, [forced.alertId], at + 700), true);
  assert.equal(forced.observedAt - forced.executedAt, 700);

  tickEnterpriseSimulation(engine, start + 5 * minute);
  assert.equal(fall.skippedAlarm, true);
  assert.equal(fall.alertId, undefined);
  assert.ok(cardiac.alertId);
  assert.equal(normal.pausedHeartbeats, 1);
  engine.restartSimulation(fall.deviceId, run.id);
  const next = forceSimulationEvent(engine, fall.deviceId, {
    event_type: "automatic_alarm", fall_detected: true, cardiac_change_detected: true,
  }, start + 6 * minute);
  assert.ok(next.fall_detected && next.cardiac_change_detected);
  assert.equal(fall.forcedIncidents.length, 2);
  stopEnterpriseSimulation(engine, run.id, start + 7 * minute);
  assert.throws(() => forceSimulationEvent(engine, device.id, { event_type: "heartbeat" }), { status: 409 });
});

test("terminar um ensaio restaurado exporta os resultados e permite apagar apenas os dados desse ensaio", () => {
  const { engine, run, real } = scenarioFixture();
  const manual = engine.registerDevice({ id: "MANUAL-1", name: "Simulado manual", source: "simulated" }, "Teste");
  const manualEvent = engine.simulateEvent(manual.id, { event_type: "manual_sos" }, start);
  const manualAlert = engine.alerts[0];
  const restored = new Engine("postgres");
  restored.restore(structuredClone(engine.snapshot()));
  assert.equal(restored.enterpriseSimulation.id, run.id);
  const stopped = stopEnterpriseSimulation(restored, run.id, start + 3 * minute);
  assert.ok(stopped.endedAt);
  assert.equal(restored.sessions.filter((work) => !work.endedAt).length, 0);
  assert.equal(restored.enterpriseSimulation.jobs.filter((job) => job.result === "interrupted").length, 50);
  assert.equal(restored.enterpriseSimulation.jobs.find((job) => job.scenario === "packet-loss").executedAt, undefined);
  assert.equal(restored.alerts.filter((alert) => alert.simulationRunId === run.id).length, 3);
  assert.deepEqual(stopEnterpriseSimulation(restored, run.id, start + 4 * minute), stopped);
  assert.equal(tickEnterpriseSimulation(restored, start + 5 * minute), false);

  const workbook = simulationReport(restored, run.id);
  const files = new Map();
  for (let offset = 0; workbook.readUInt32LE(offset) === 0x04034b50;) {
    const size = workbook.readUInt32LE(offset + 18);
    const startName = offset + 30;
    const endName = startName + workbook.readUInt16LE(offset + 26);
    files.set(workbook.toString("utf8", startName, endName), inflateRawSync(workbook.subarray(endName, endName + size)).toString());
    offset = endName + size;
  }
  assert.match(files.get("xl/workbook.xml"), /Resumo.*Comunicação.*Incidentes.*Trabalhos/);
  assert.match(files.get("xl/worksheets/sheet4.xml"), /<row r="51">/);
  assert.doesNotMatch(files.get("xl/worksheets/sheet4.xml"), /REAL-1|Wearable real|MANUAL-1/);

  deleteEnterpriseSimulation(restored, run.id);
  assert.equal(restored.enterpriseSimulation, null);
  assert.deepEqual(restored.devices.map((device) => device.id).sort(), [manual.id, real.id].sort());
  assert.equal(restored.sessions.length, 0);
  assert.equal(restored.technicians.some((technician) => technician.simulationRunId === run.id), false);
  assert.deepEqual(restored.alerts.map((alert) => alert.id), [manualAlert.id]);
  assert.deepEqual(restored.telemetry.map((event) => event.deviceId), [manual.id]);
  assert.deepEqual(restored.seenEventKeys, [`simulated:${manual.id}:${manualEvent.event_id}:manual_sos`]);
  assert.throws(() => simulationReport(restored, run.id), { status: 404 });

  const next = startEnterpriseSimulation(restored, "Teste", start + 4 * minute, () => 0.999);
  assert.equal(next.jobs, 200);
  assert.throws(() => stopEnterpriseSimulation(restored, run.id, start + 4 * minute), { status: 404 });
  tickEnterpriseSimulation(restored, start + 95 * minute);
  assert.ok(restored.enterpriseSimulation.jobs.every((job) => job.result === "completed" && job.heartbeats === 18));
  assert.equal(restored.checkWorkDeadlines(start + 95 * minute), false);
});

test("arranque arquiva ensaios órfãos sem apagar o ensaio em curso", async () => {
  const { engine, run, real } = scenarioFixture();
  stopEnterpriseSimulation(engine, run.id, start + 3 * minute);
  const previousDevice = engine.devices.find((device) => device.simulationRunId === run.id);
  const manual = engine.registerDevice({ id: "MANUAL-1", name: "Simulado manual", source: "simulated" }, "Teste");
  const active = startEnterpriseSimulation(engine, "Teste", start + 4 * minute, () => 0.9);
  const restored = new Engine("postgres");
  restored.restore(structuredClone(engine.snapshot()));
  const store = new Store(true);
  const reports = await recoverFinishedSimulations(restored, store, start + 5 * minute);
  await store.save(restored.snapshot(), [], reports);

  assert.equal(restored.lastSimulationReportId, run.id);
  assert.equal(restored.enterpriseSimulation.id, active.id);
  assert.equal(restored.sessions.length, active.jobs);
  assert.equal(restored.devices.length, active.jobs + 2);
  assert.ok(restored.devices.some(({ id }) => id === manual.id));
  assert.ok(restored.devices.some(({ id }) => id === real.id));
  assert.ok(restored.alerts.every((alert) => alert.simulationRunId !== run.id));
  assert.ok(restored.telemetry.every((event) => event.deviceId !== previousDevice.id));
  assert.equal((await store.simulationReport(run.id)).subarray(0, 2).toString(), "PK");
  assert.deepEqual(await recoverFinishedSimulations(restored, store), []);
});

test("falha do acelerómetro e do ECG impede os alarmes que dependem desses sensores", () => {
  const { engine, run } = scenarioFixture();
  const [fall, cardiac, both] = engine.enterpriseSimulation.jobs;
  for (const job of [fall, cardiac, both]) {
    const device = engine.devices.find((item) => item.id === job.deviceId);
    engine.configureSimulation(device.id, {
      ...device.simulation, accelerometerAvailable: false, bpm_valid: job === both,
    }, run.id);
  }
  assert.throws(() => forceSimulationEvent(engine, fall.deviceId, {
    event_type: "automatic_alarm", fall_detected: true,
  }, start), /sensor/);
  tickEnterpriseSimulation(engine, start + minute);
  assert.equal(fall.skippedAlarmReason, "sensor");
  assert.equal(cardiac.skippedAlarmReason, "sensor");
  const incident = engine.alerts.find((alert) => alert.id === both.alertId);
  assert.equal(incident.fall_detected, false);
  assert.equal(incident.cardiac_change_detected, true);
});
