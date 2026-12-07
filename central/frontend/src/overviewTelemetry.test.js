import test from "node:test";
import assert from "node:assert/strict";
import { overviewIndex, elapsedSeconds, duration, fieldHeartRate, fieldPosition, overviewStatus } from "./overviewTelemetry.js";

test("the consolidated contact reading uses a later SOS instead of repeating an older heartbeat", () => {
  const heartbeat = { deviceId: "A", event_type: "heartbeat", received_at: "2026-12-05T14:30:00Z" };
  const sos = { deviceId: "A", event_type: "manual_sos", received_at: "2026-12-05T14:32:00Z" };
  const result = overviewIndex([{ id: "A", latest: sos }], [heartbeat]);
  assert.equal(result.latest.get("A"), sos);
  assert.equal(overviewIndex([{ id: "A", latest: sos }], []).latest.get("A"), sos);
});

test("fix age includes time since receipt; invalid coordinates and unknown age are never fabricated", () => {
  const now = Date.parse("2026-12-05T14:32:26Z");
  const event = { gps_valid: true, latitude: 40.661, longitude: -7.9097, gps_age_s: 10, received_at: "2026-12-05T14:31:58Z" };
  assert.equal(fieldPosition(event, now).age, 38);
  assert.equal(fieldPosition(event, now).coordinates, "40.661000, -7.909700");
  assert.equal(fieldPosition({ ...event, gps_age_s: null }, now).age, null);
  for (const changes of [{ gps_valid: false }, { latitude: null }, { latitude: 91 }, { longitude: NaN }]) {
    const position = fieldPosition({ ...event, ...changes }, now);
    assert.equal(position.valid, false);
    assert.equal(position.coordinates, "—");
    assert.equal(position.age, null);
  }
});

test("an index is chronological, rejects mismatched latest identity and tolerates empty data", () => {
  const older = { deviceId: "A", received_at: "2026-12-05T10:00:00Z" };
  const newer = { deviceId: "A", received_at: "2026-12-05T11:00:00Z" };
  const result = overviewIndex([{ id: "A", latest: { deviceId: "B", received_at: "2026-12-05T12:00:00Z" } }], [older, newer]);
  assert.equal(result.latest.get("A"), newer);
  assert.equal(overviewIndex([], []).latest.size, 0);
  assert.equal(elapsedSeconds(null, Date.now()), null);
  assert.equal(duration(null), "—");
});

test("an emergency wins over confirmed contact; lack of alarm alone never implies operational health", () => {
  assert.deepEqual(overviewStatus({}, { id: "alert" }, "Contacto recebido"), { tone: "emergency", label: "Emergência ativa" });
  assert.equal(overviewStatus({}, null, "Contacto recebido").label, "Contacto confirmado");
  assert.equal(overviewStatus({}, null, "A aguardar primeiro contacto").tone, "neutral");
  assert.equal(overviewStatus({}, null, "Contacto em falta").tone, "warning");
  assert.equal(overviewStatus({ simulation: { paused: true } }, null, "Contacto interrompido (simulado)").tone, "warning");
});

test("cardiac inspection uses the latest message without reusing an older valid BPM", () => {
  const heartbeat = { deviceId: "A", received_at: "2026-12-06T14:30:00Z", bpm_valid: true, bpm_mean: 74, bpm_reference: 72 };
  const invalidSos = { deviceId: "A", received_at: "2026-12-06T14:31:00Z", bpm_valid: false, bpm_mean: null, bpm_reference: null };
  const device = { id: "A", lastSeen: invalidSos.received_at, latest: invalidSos };
  assert.equal(fieldHeartRate(device, overviewIndex([device], [heartbeat]).latest.get("A")).label, "Sem leitura válida");
  assert.equal(fieldHeartRate({ lastSeen: heartbeat.received_at }, { ...heartbeat, bpm_reference: null }).note, "válido na mensagem");
  for (const bpm_mean of [null, 0, NaN, undefined]) {
    assert.equal(fieldHeartRate(device, { ...heartbeat, bpm_mean }).label, "Sem leitura válida");
  }
});
