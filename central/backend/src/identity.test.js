import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { devEuiSchema, deviceInputSchema } from "./domain/contracts.js";
import { Engine } from "./engine.js";
import { userSnapshot } from "./app.js";

const A = "0102030405060708";
const B = "1020304050607080";
function setup() {
  const engine = new Engine();
  engine.seed();
  const real = engine.devices.find((device) => device.source === "real");
  engine.bindDevice(real.id, A, "Operador");
  const second = engine.registerDevice(
    { id: "PROTO-B", name: "Segundo protótipo", source: "real", devEui: B },
    "Operador",
  );
  return { engine, real, second };
}
function event(deviceId, devEui, eventId = 1) {
  return {
    source: "real", deviceId, devEui,
    payload_version: 1, event_type: "manual_sos", event_id: eventId,
    manual_sos: true, fall_detected: false, cardiac_change_detected: false,
    bpm_valid: false, bpm_mean: null, bpm_reference: null,
    gps_valid: false, latitude: null, longitude: null, gps_age_s: null,
    event_time_utc: null, received_at: new Date().toISOString(), cancel_elapsed_s: null,
  };
}

test("DevEUI canónico e exclusivo; simulados e segredos não entram no registo", () => {
  const { engine } = setup();
  assert.equal(devEuiSchema.parse("01:02:03:04:05:06:07:08"), A);
  assert.equal(devEuiSchema.safeParse("PROTO-01").success, false);
  assert.throws(() => engine.registerDevice(
    { id: "DUP", name: "Duplicado", source: "real", devEui: "01-02-03-04-05-06-07-08" },
    "Operador",
  ), /já associado/);
  assert.throws(() => engine.registerDevice(
    { id: "SIM", name: "Simulado", source: "simulated", devEui: A },
    "Operador",
  ));
  assert.equal(deviceInputSchema.safeParse({
    id: "SECRET", name: "Teste", source: "real", appKey: "secret",
  }).success, false);
});

test("um wearable não pode enviar eventos para o registo de outro DevEUI", () => {
  const { engine, real, second } = setup();
  engine.ingestWearable(event(real.id, A, 1));
  engine.ingestWearable(event(second.id, B, 1));
  assert.equal(engine.alerts.length, 2);
  assert.throws(() => engine.ingestWearable(event(second.id, A, 2)), /DevEUI/);
  assert.equal(engine.telemetry.length, 2);
});

test("associação a técnico é exclusiva e não pode mudar durante trabalho ativo", () => {
  const { engine, real, second } = setup();
  const tech = engine.technicians.find((technician) => technician.deviceId === real.id);
  const other = engine.technicians.find((technician) => technician.id !== tech.id);
  assert.throws(() => engine.assignDevice(other.id, real.id), /já atribuído/);
  const session = engine.startSession(tech.id, {
    operationId: randomUUID(), task: "height", site: "Ensaio",
    responsibleId: "R-1", durationMinutes: 60,
  });
  assert.throws(() => engine.assignDevice(tech.id, second.id), /Termina/);
  assert.throws(() => engine.bindDevice(real.id, "0011223344556677", "Operador"), /Termina/);
  engine.updateSession(tech.id, session.id, {
    operationId: randomUUID(), expectedVersion: 1, action: "finish",
  });
  engine.assignDevice(tech.id, second.id);
  assert.equal(tech.deviceId, second.id);
  engine.assignDevice(tech.id, null);
  assert.throws(() => engine.startSession(tech.id, {
    operationId: randomUUID(), task: "height", site: "Ensaio",
    responsibleId: "R-1", durationMinutes: 60,
  }), /Associa primeiro/);
});

test("trocar DevEUI limpa estado ao vivo e preserva o histórico do incidente", () => {
  const { engine, real } = setup();
  engine.ingestWearable(event(real.id, A));
  const alert = engine.alerts[0];
  engine.bindDevice(real.id, "0011223344556677", "Operador");
  assert.equal(real.latest, null);
  assert.equal(real.lastSeen, null);
  assert.equal(real.lastGpsFix, null);
  assert.equal(engine.telemetry.length, 1);
  assert.equal(alert.devEui, A);
  assert.equal(real.identityHistory?.length, 2);
  assert.throws(() => engine.ingestWearable(event(real.id, A, 2)), /DevEUI/);
});

test("nova atribuição não divulga ao técnico leituras anteriores de outro utilizador", () => {
  const { engine, second } = setup();
  const tech = engine.technicians[0];
  const now = Date.now();
  engine.ingestWearable({ ...event(second.id, B), received_at: new Date(now).toISOString() });
  engine.assignDevice(tech.id, second.id, now + 1000);
  const snapshot = userSnapshot(engine.snapshot(), {
    id: tech.id, name: tech.name, role: "technician", technicianId: tech.id,
  });
  assert.equal(snapshot.telemetry.length, 0);
  assert.equal(snapshot.alerts.length, 0);
  assert.equal(snapshot.devices[0].latest, null);
});

test("registo sem DevEUI não adivinha a identidade a partir do ID interno", () => {
  const engine = new Engine();
  engine.seed();
  const real = engine.devices.find((device) => device.source === "real");
  assert.throws(() => engine.ingestWearable(event(real.id, A)), /DevEUI/);
  assert.throws(() => engine.startSession(engine.technicians[0].id, {
    operationId: randomUUID(), task: "ground", site: "Teste",
    responsibleId: "R-1", durationMinutes: 60,
  }), /DevEUI/);
  assert.equal(real.lastSeen, null);
});
