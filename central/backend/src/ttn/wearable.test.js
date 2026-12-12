import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../domain/engine.js";

const now = Date.parse("2026-11-16T12:00:00.000Z");
function fixture() {
  const engine = new Engine();
  engine.seed();
  const real = engine.registerDevice(
    { id: "REAL-1", name: "Wearable de ensaio", source: "real", devEui: "0102030405060708" }, "Teste",
  );
  const simulated = [1, 2].map((i) => engine.registerDevice({ id: `SIM-${i}`, name: `Simulado ${i}`, source: "simulated" }, "Teste"));
  return { engine, simulated, real };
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
  assert.throws(() => engine.ingestWearable(realEvent(real.id, { devEui: "AABBCCDDEEFF0011" })), /DevEUI/);
  assert.throws(() => engine.ingestWearable(realEvent(real.id, { gps_valid: false, latitude: 0, longitude: 0 })), /GPS/);
  assert.throws(() => engine.ingestWearable(realEvent(real.id, { bpm_valid: false, bpm_mean: 80 })), /BPM/);
});

test("prazo base de contacto é de 11 minutos e mantém os valores personalizados", () => {
  const engine = new Engine();
  assert.equal(engine.contactMissingMinutes, 11);
  engine.restore({ contactMissingMinutes: 75 });
  assert.equal(engine.contactMissingMinutes, 11);
  engine.restore({ contactMissingMinutes: 90 });
  assert.equal(engine.contactMissingMinutes, 90);

  assert.throws(() => engine.setContactMissingMinutes(5), /entre 6 e 1440/);
  assert.throws(() => engine.setContactMissingMinutes(1441), /entre 6 e 1440/);
  engine.setContactMissingMinutes(11);
  assert.equal(engine.contactMissingMinutes, 11);
  engine.setContactMissingMinutes(75);
  engine.restore(engine.snapshot());
  assert.equal(engine.contactMissingMinutes, 75);
});

test("simulador envia heartbeats de 5 em 5 minutos", () => {
  const { engine, simulated } = fixture();
  assert.equal(engine.tickWearables(now), true);
  assert.equal(engine.tickWearables(now + 299_999), false);
  assert.equal(engine.tickWearables(now + 300_000), true);
  assert.equal(engine.telemetry.length, simulated.length * 2);
  assert.ok(simulated.every((device) => device.lastSeen === new Date(now + 300_000).toISOString()));
});
