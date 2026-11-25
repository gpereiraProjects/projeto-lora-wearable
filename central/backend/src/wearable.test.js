import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "./engine.js";

const now = Date.parse("2026-11-16T12:00:00.000Z");
function fixture() {
  const engine = new Engine();
  engine.seed();
  return { engine, simulated: engine.devices.filter((d) => d.source === "simulated"), real: engine.devices.find((d) => d.source === "real") };
}
function realEvent(deviceId, overrides = {}) {
  return {
    source: "real", deviceId, devEui: "0102030405060708",
    payload_version: 1, event_type: "manual_sos", event_id: 12,
    manual_sos: true, fall_detected: false, cardiac_change_detected: false,
    bpm_valid: false, bpm_mean: null, bpm_reference: null,
    gps_valid: false, latitude: null, longitude: null, gps_age_s: null,
    event_time_utc: null, received_at: new Date(now).toISOString(), cancel_elapsed_s: null,
    ...overrides,
  };
}
test("emergência FPort 3 abre imediatamente e repetição não duplica após restauro", () => {
  const { engine, real } = fixture();
  engine.bindDevice(real.id, "0102030405060708", "Teste");
  const first = realEvent(real.id);
  assert.equal(engine.ingestWearable(first), true);
  assert.equal(engine.ingestWearable(first), false);
  assert.equal(engine.alerts.length, 1);
  assert.equal(engine.alerts[0].status, "emergency");
  assert.equal(engine.alerts[0].deadlineAt, null);
  assert.equal(engine.alerts[0].location, null);
  const restored = new Engine();
  restored.restore(structuredClone(engine.snapshot()));
  assert.equal(restored.ingestWearable(first), false);
  assert.equal(restored.alerts.length, 1);
});
test("cancelamento isolado é auditoria; heartbeat atualiza contacto sem incidente", () => {
  const { engine, real } = fixture();
  engine.bindDevice(real.id, "0102030405060708", "Teste");
  const cancelled = realEvent(real.id, {
    event_type: "cancelled", manual_sos: false, fall_detected: true,
    cancel_elapsed_s: 3, event_id: 13,
  });
  engine.ingestWearable(cancelled);
  assert.equal(engine.alerts.length, 0);
  const heartbeat = realEvent(real.id, {
    event_type: "heartbeat", manual_sos: false, event_id: null,
    received_at: new Date(now + 1800000).toISOString(),
  });
  engine.ingestWearable(heartbeat);
  engine.ingestWearable({ ...heartbeat, received_at: new Date(now + 3600000).toISOString() });
  assert.equal(engine.telemetry.length, 3);
  assert.equal(real.lastSeen, new Date(now + 3600000).toISOString());
  assert.equal(engine.alerts.length, 0);
});
test("deduplicação distingue tipo de evento e DevEUI", () => {
  const { engine, real } = fixture();
  engine.bindDevice(real.id, "0102030405060708", "Teste");
  const second = engine.registerDevice({ id: "REAL-2", name: "Segundo", source: "real", devEui: "1020304050607080" }, "Teste");
  const cancelled = realEvent(real.id, { event_type: "cancelled", manual_sos: false, event_id: 50, cancel_elapsed_s: 3 });
  engine.ingestWearable(cancelled);
  engine.ingestWearable({ ...cancelled, event_type: "automatic_alarm", cancel_elapsed_s: null, fall_detected: true });
  engine.ingestWearable({ ...cancelled, deviceId: second.id, devEui: second.devEui });
  assert.equal(engine.telemetry.length, 3);
  assert.equal(engine.alerts.length, 1);
  assert.equal(engine.ingestWearable(cancelled), false);
});
test("simulação usa apenas campos FPort 3, locais independentes e emergência retida", () => {
  const { engine, simulated } = fixture();
  engine.tickWearables(now);
  assert.equal(engine.telemetry.length, simulated.length);
  assert.ok(engine.telemetry.every((e) => e.event_type === "heartbeat" && e.event_id === null));
  assert.notEqual(simulated[0].simulation.latitude, simulated[1].simulation.latitude);
  const d = simulated[0];
  engine.configureSimulation(d.id, { ...d.simulation, bpm_valid: false, gps_valid: false, utc_valid: false });
  const event = engine.simulateEvent(d.id, { event_type: "automatic_alarm", fall_detected: true }, now + 1000);
  assert.equal(event.bpm_mean, null);
  assert.equal(event.latitude, null);
  assert.equal(event.event_time_utc, null);
  assert.equal(engine.alerts[0].status, "emergency");
  assert.throws(() => engine.simulateEvent(d.id, { event_type: "cancelled" }, now + 2000), /Emergência ativa/);
  engine.restartSimulation(d.id);
  engine.simulateEvent(d.id, { event_type: "cancelled", fall_detected: true }, now + 3000);
  assert.equal(engine.alerts.length, 1);
  assert.equal(engine.telemetry.at(-1).event_type, "cancelled");
  assert.ok(engine.telemetry.every((e) => !("battery" in e) && !("iAmOk" in e) && !("acceleration" in e)));
});
test("identidade e flags inválidas são rejeitadas", () => {
  const { engine, real } = fixture();
  engine.bindDevice(real.id, "0102030405060708", "Teste");
  assert.throws(() => engine.ingestWearable(realEvent(real.id, { devEui: "AABBCCDDEEFF0011" })), /DevEUI/);
  assert.throws(() => engine.ingestWearable(realEvent(real.id, { gps_valid: false, latitude: 0, longitude: 0 })), /GPS/);
  assert.throws(() => engine.ingestWearable(realEvent(real.id, { bpm_valid: false, bpm_mean: 80 })), /BPM/);
  assert.throws(() => engine.setContactMissingMinutes(30), /limiar/);
  engine.setContactMissingMinutes(90);
  assert.equal(engine.contactMissingMinutes, 90);
});
