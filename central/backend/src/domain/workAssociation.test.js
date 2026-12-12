import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Engine } from "./engine.js";
import { userSnapshot } from "../http/app.js";

const start = Date.parse("2026-11-26T14:00:00Z");
const place = { latitude: 40.659, longitude: -7.913 };
const real = "GUARDIAN-001";
const devEui = "0102030405060708";
const secondDevice = "REAL-TEST";
const secondEui = "A000000000000002";
const north = (metres) => ({ ...place, latitude: place.latitude + metres / 111195 });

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

test("um wearable à mesma distância de duas tarefas aguarda a decisão do operador", () => {
  const { engine, task, uplink } = fixture();
  const first = task("T-1");
  const second = task("T-2");
  uplink(1000);
  engine.associateWearables(start + 16000);
  assert.equal(first.associationStatus, "ambiguous");
  assert.equal(second.associationStatus, "ambiguous");
  assert.equal(first.deviceId, null);
  assert.equal(second.deviceId, null);
  assert.deepEqual(first.associationCandidates.map(({ deviceId }) => deviceId), [real]);
  assert.deepEqual(second.associationCandidates.map(({ deviceId }) => deviceId), [real]);
  assert.equal(userSnapshot(engine.snapshot(), { role: "technician", technicianId: "T-1" }).sessions[0].associationCandidates, undefined);
  engine.assignAmbiguousWearable(first.id, real, "Operadora", start + 17000);
  assert.equal(first.deviceId, real);
  assert.match(first.events.at(-1).detail, /manualmente por Operadora/);
  assert.equal(second.associationStatus, "pending");
  assert.equal(second.associationCandidates, undefined);
  assert.throws(() => engine.assignAmbiguousWearable(second.id, real, "Operadora", start + 18000), { status: 409 });
});

test("dois wearables na mesma área bloqueiam a associação mesmo se uma amostra expirar", () => {
  const { engine, task, uplink } = fixture();
  const work = task("T-1");
  engine.registerDevice({ id: secondDevice, name: "Segundo", source: "real", devEui: secondEui }, "Operador");
  uplink(1000);
  uplink(2000, { deviceId: secondDevice, devEui: secondEui, gps_age_s: 20 });
  engine.associateWearables(start + 22000);
  assert.equal(work.associationStatus, "ambiguous");
  engine.associateWearables(start + 43000);
  assert.equal(work.deviceId, null);
  assert.equal(work.associationStatus, "ambiguous");
  const restored = new Engine();
  restored.restore(structuredClone(engine.snapshot()));
  restored.associateWearables(start + 80000);
  assert.equal(restored.sessions[0].associationCandidates.length, 2);
  restored.assignAmbiguousWearable(work.id, secondDevice, "Operador", start + 81000);
  assert.equal(restored.sessions[0].deviceId, secondDevice);
  assert.equal(restored.sessions[0].associationCandidates, undefined);
});

test("entre dois trabalhos elegíveis, um único wearable é atribuído ao mais próximo", () => {
  const { engine, task, uplink } = fixture();
  const near = task("T-1", north(5));
  const far = task("T-2", north(20));
  uplink(1000);
  assert.equal(near.deviceId, null);
  engine.associateWearables(start + 16000);
  assert.equal(near.deviceId, real);
  assert.equal(far.deviceId, null);
  assert.equal(far.associationStatus, "pending");
});

test("dois wearables para dois trabalhos minimizam a soma das distâncias", () => {
  const { engine, task, uplink } = fixture();
  engine.registerDevice({ id: secondDevice, name: "Segundo", source: "real", devEui: secondEui }, "Operador");
  const first = task("T-1", north(0));
  const second = task("T-2", north(9));
  uplink(1000, north(4));
  uplink(2000, { deviceId: secondDevice, devEui: secondEui, ...north(20) });
  engine.associateWearables(start + 17000);
  assert.equal(first.deviceId, real);
  assert.equal(second.deviceId, secondDevice);
});

test("a associação maximiza o número de trabalhos sem sair do raio", () => {
  const { engine, task, uplink } = fixture();
  engine.registerDevice({ id: secondDevice, name: "Segundo", source: "real", devEui: secondEui }, "Operador");
  const first = task("T-1", north(0));
  const second = task("T-2", north(25));
  uplink(1000, north(10));
  uplink(2000, { deviceId: secondDevice, devEui: secondEui, ...north(-40) });
  engine.associateWearables(start + 17000);
  assert.equal(first.deviceId, secondDevice);
  assert.equal(second.deviceId, real);
});

test("duas combinações empatadas são confirmadas sem reutilizar um wearable", () => {
  const { engine, task, uplink } = fixture();
  engine.registerDevice({ id: secondDevice, name: "Segundo", source: "real", devEui: secondEui }, "Operador");
  const first = task("T-1");
  const second = task("T-2");
  uplink(1000, north(5));
  uplink(2000, { deviceId: secondDevice, devEui: secondEui, ...north(10) });
  engine.associateWearables(start + 17000);
  assert.equal(first.associationStatus, "ambiguous");
  assert.equal(second.associationStatus, "ambiguous");
  assert.equal(first.associationCandidates.length, 2);
  assert.equal(second.associationCandidates.length, 2);
  engine.assignAmbiguousWearable(first.id, secondDevice, "Operadora", start + 18000);
  assert.deepEqual(second.associationCandidates.map(({ deviceId }) => deviceId), [real]);
  assert.throws(() => engine.assignAmbiguousWearable(second.id, secondDevice, "Operadora", start + 19000), { status: 409 });
  engine.assignAmbiguousWearable(second.id, real, "Operadora", start + 20000);
  assert.equal(first.deviceId, secondDevice);
  assert.equal(second.deviceId, real);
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
