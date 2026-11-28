import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Engine } from "./engine.js";
import { userSnapshot } from "./app.js";

const start = Date.parse("2026-11-26T14:00:00Z");
const place = { latitude: 40.659, longitude: -7.913 };
const real = "GUARDIAN-001";
const devEui = "0102030405060708";

function fixture() {
  const engine = new Engine();
  engine.seed();
  engine.registerDevice({ id: real, name: "Wearable de ensaio", source: "real", devEui }, "Operador");
  function task(technicianId, plannedLocation = place) {
    return engine.startSession(technicianId, {
      operationId: randomUUID(), task: "ground", site: "Local de teste",
      durationMinutes: 1, plannedLocation,
    }, start);
  }
  function uplink(ms, changes = {}) {
    const now = start + ms;
    engine.ingestWearable({
      source: "real", deviceId: real, devEui, payload_version: 1,
      event_type: "heartbeat", event_id: null, manual_sos: false, fall_detected: false,
      cardiac_change_detected: false, bpm_valid: false, bpm_mean: null, bpm_reference: null,
      gps_valid: true, ...place, gps_age_s: 1, event_time_utc: null,
      received_at: new Date(now).toISOString(), cancel_elapsed_s: null, ...changes,
    }, now);
  }
  return { engine, task, uplink };
}

test("o trabalho é visível sem wearable e recebe o wearable após heartbeat próximo e recente", () => {
  const { engine, task, uplink } = fixture();
  const work = task("T-2");
  const tech = { role: "technician", technicianId: "T-2" };
  assert.equal(work.deviceId, null);
  assert.equal(userSnapshot(engine.snapshot(), tech).devices.length, 0);
  uplink(1000, { longitude: place.longitude + 0.01 });
  engine.associateWearables(start + 16000);
  assert.equal(work.deviceId, null);
  uplink(17000, { gps_age_s: 255 });
  engine.associateWearables(start + 32000);
  assert.equal(work.deviceId, null);
  uplink(33000);
  engine.associateWearables(start + 48000);
  assert.equal(work.deviceId, real);
  assert.equal(work.associationStatus, "associated");
  assert.equal(userSnapshot(engine.snapshot(), tech).devices[0].id, real);
  assert.equal(work.associationPosition.latitude, place.latitude);
  uplink(50000, { event_type: "manual_sos", manual_sos: true, event_id: 1 });
  assert.equal(engine.alerts[0].sessionId, work.id);
  assert.equal(engine.alerts[0].technicianId, "T-2");
});

test("um tipo novo entra no catálogo, pode iniciar uma tarefa e sobrevive ao restauro", () => {
  const { engine } = fixture();
  const type = engine.addTask("Inspeção de equipamento");
  assert.throws(() => engine.addTask("INSPEÇÃO DE EQUIPAMENTO"), /já existe/);
  const input = { operationId: randomUUID(), task: type.id, site: "Oficina", durationMinutes: 1, plannedLocation: place };
  assert.throws(() => engine.startSession("T-2", { ...input, task: "missing" }, start), /Tipo de trabalho inexistente/);
  const work = engine.startSession("T-2", input, start);
  assert.equal(work.task, type.id);
  assert.match(work.events[0].detail, /Inspeção de equipamento/);
  const restored = new Engine();
  restored.restore(structuredClone(engine.snapshot()));
  assert.deepEqual(restored.tasks.find((task) => task.id === type.id), type);
  assert.equal(restored.sessions[0].task, type.id);
  restored.tick(start + 60_000);
});

test("um wearable perto de duas tarefas não as associa", () => {
  const { engine, task, uplink } = fixture();
  const first = task("T-1");
  const second = task("T-2");
  uplink(1000);
  engine.associateWearables(start + 16000);
  assert.equal(first.associationStatus, "ambiguous");
  assert.equal(second.associationStatus, "ambiguous");
  assert.equal(first.deviceId, null);
  assert.equal(second.deviceId, null);
});

test("dois wearables na mesma área bloqueiam a associação mesmo se uma amostra expirar", () => {
  const { engine, task, uplink } = fixture();
  const work = task("T-1");
  const another = "REAL-TEST";
  const anotherEui = "A000000000000002";
  engine.registerDevice({ id: another, name: "Segundo", source: "real", devEui: anotherEui }, "Operador");
  uplink(1000);
  uplink(2000, { deviceId: another, devEui: anotherEui, gps_age_s: 20 });
  engine.associateWearables(start + 22000);
  assert.equal(work.associationStatus, "ambiguous");
  engine.associateWearables(start + 43000);
  assert.equal(work.deviceId, null);
  assert.equal(work.associationStatus, "ambiguous");
});

test("o prazo cria um único alerta sem equipamento mesmo com o simulador parado", () => {
  const { engine, task } = fixture();
  const work = task("T-1");
  engine.running = false;
  assert.equal(engine.checkWorkDeadlines(start + 59999), false);
  assert.equal(engine.checkWorkDeadlines(start + 60000), true);
  assert.equal(engine.checkWorkDeadlines(start + 120000), false);
  assert.equal(engine.alerts[0].deviceId, null);
  assert.equal(engine.alerts[0].sessionId, work.id);
  assert.equal(engine.alerts[0].kind, "overdue");
});

test("um wearable libertado precisa de um novo heartbeat para mudar de trabalho", () => {
  const { engine, task, uplink } = fixture();
  const first = task("T-1");
  uplink(1000);
  engine.associateWearables(start + 16000);
  assert.equal(first.deviceId, real);
  const second = task("T-2");
  uplink(20000);
  engine.updateSession("T-1", first.id, {
    operationId: randomUUID(), expectedVersion: first.version, action: "finish",
  }, start + 25000);
  engine.associateWearables(start + 40000);
  assert.equal(second.deviceId, null);
  uplink(41000);
  engine.associateWearables(start + 56000);
  assert.equal(second.deviceId, real);
});
