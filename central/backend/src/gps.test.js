import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  gpsSchema,
  telemetrySchema,
  selectPosition,
  POSITION_FRESHNESS_MS,
} from "./domain/contracts.js";
import { Engine } from "./engine.js";
const now = Date.now();
function setup() {
  const engine = new Engine();
  engine.seed();
  const device = engine.registerDevice(
    { id: "REAL-1", name: "Wearable de ensaio", source: "real", devEui: "0102030405060708" }, "Teste",
  );
  const technician = engine.technicians[0];
  engine.assignDevice(technician.id, device.id);
  return { engine, device, technician };
}
function fix(at = now, latitude = 38.72) {
  return {
    fix: true,
    latitude,
    longitude: -9.14,
    capturedAt: new Date(at).toISOString(),
    accuracy: null,
    satellites: 8,
  };
}
function ingest(e, id, gps, at = now, extra = {}) {
  e.ingest(
    telemetrySchema.parse({
      id: randomUUID(),
      deviceId: id,
      timestamp: new Date(at).toISOString(),
      rssi: -80,
      gps,
      ...extra,
    }),
    at,
  );
}
test("GPS distingue posição válida, ausência de fix e ausência de dados", () => {
  assert.equal(
    gpsSchema.safeParse({
      fix: true,
      latitude: 91,
      longitude: 0,
      capturedAt: new Date(now).toISOString(),
    }).success,
    false,
  );
  assert.equal(
    gpsSchema.safeParse({ fix: true, capturedAt: new Date(now).toISOString() })
      .success,
    false,
  );
  assert.equal(
    gpsSchema.safeParse({
      fix: false,
      latitude: 0,
      longitude: 0,
      capturedAt: new Date(now).toISOString(),
    }).success,
    false,
  );
  assert.equal(gpsSchema.safeParse({ ...fix(), accuracy: -1 }).success, false);
  assert.equal(
    gpsSchema.safeParse({ ...fix(), satellites: 1.5 }).success,
    false,
  );
  const equator = gpsSchema.parse({ ...fix(), latitude: 0, longitude: 0 });
  assert.ok(equator.fix);
  assert.equal(equator.latitude, 0);
  const { engine, device } = setup();
  ingest(engine, device.id);
  assert.equal(device.gpsReport, null);
  assert.equal(selectPosition(device, now), null);
});
test("perder fix mantém coordenadas anteriores e não gera emergência nem perda de comunicação", () => {
  const { engine, device } = setup();
  ingest(engine, device.id, fix());
  ingest(
    engine,
    device.id,
    {
      fix: false,
      capturedAt: new Date(now + 1000).toISOString(),
      satellites: 0,
    },
    now + 1000,
  );
  assert.equal(device.gpsReport?.fix, false);
  assert.equal(device.lastGpsFix?.latitude, 38.72);
  assert.equal(device.lastGpsFix?.capturedAt, new Date(now).toISOString());
  assert.equal(selectPosition(device, now + 1000)?.historical, true);
  assert.equal(engine.alerts.length, 0);
  assert.equal(device.lastSeen, new Date(now + 1000).toISOString());
});
test("pacote sem GPS não apaga fix e timestamps antigos não substituem posições mais recentes", () => {
  const { engine, device } = setup();
  ingest(engine, device.id, fix(now + 2000, 39), now + 2000);
  ingest(engine, device.id, fix(now, 38), now);
  ingest(engine, device.id, undefined, now + 3000);
  assert.equal(device.lastGpsFix?.latitude, 39);
  assert.equal(
    device.gpsReport?.capturedAt,
    new Date(now + 2000).toISOString(),
  );
});
test("seleção usa exclusivamente o GPS e identifica posições antigas", () => {
  const { engine, device } = setup();
  ingest(engine, device.id, fix());
  assert.equal(selectPosition(device, now)?.source, "device");
  assert.equal(
    selectPosition(device, now + POSITION_FRESHNESS_MS + 1)?.historical,
    true,
  );
  ingest(
    engine,
    device.id,
    { fix: false, capturedAt: new Date(now + 1000).toISOString() },
    now + 1000,
  );
  assert.equal(selectPosition(device, now + 1000)?.historical, true);
  assert.equal(selectPosition(undefined, now), null);
});
test("incidente preserva a posição no momento da deteção mesmo com novas leituras", () => {
  const { engine, device, technician } = setup();
  const session = engine.startSession(
    technician.id,
    {
      operationId: randomUUID(),
      task: "height",
      site: "Poste de ensaio",
      durationMinutes: 60,
    },
    now,
  );
  ingest(engine, device.id, fix(), now, { sos: true });
  const incident = engine.alerts[0];
  assert.equal(incident.location?.latitude, 38.72);
  assert.equal(incident.location?.source, "device");
  ingest(engine, device.id, fix(now + 1000, 39), now + 1000);
  assert.equal(incident.location?.latitude, 38.72);
  engine.updateSession(
    technician.id,
    session.id,
    { operationId: randomUUID(), expectedVersion: 1, action: "finish" },
    now + 2000,
  );
  assert.equal(session.endPosition?.latitude, 39);
  ingest(engine, device.id, fix(now + 3000, 40), now + 3000);
  assert.equal(session.endPosition?.latitude, 39);
});
test("sem GPS o incidente fica sem coordenadas; restauro elimina localizações móveis antigas", () => {
  const { engine, device, technician } = setup();
  engine.startSession(
    technician.id,
    {
      operationId: randomUUID(),
      task: "ground",
      site: "Sem fix",
      durationMinutes: 60,
    },
    now,
  );
  ingest(engine, device.id, undefined, now, { sos: true });
  assert.equal(engine.alerts[0].location, null);
  ingest(engine, device.id, fix(now + 1000), now + 1000);
  ingest(
    engine,
    device.id,
    { fix: false, capturedAt: new Date(now + 2000).toISOString() },
    now + 2000,
  );
  const legacy = JSON.parse(JSON.stringify(engine.snapshot()));
  const removedPosition = {
    source: "phone",
    latitude: 40,
    longitude: -8,
    accuracy: 15,
    capturedAt: new Date(now).toISOString(),
    historical: false,
  };
  legacy.sessions[0].location = removedPosition;
  legacy.sessions[0].endPosition = removedPosition;
  legacy.alerts[0].location = removedPosition;
  const restored = new Engine();
  restored.restore(legacy);
  assert.equal(
    restored.devices.find((d) => d.id === device.id)?.lastGpsFix?.latitude,
    38.72,
  );
  assert.equal(
    restored.devices.find((d) => d.id === device.id)?.gpsReport?.fix,
    false,
  );
  assert.equal(restored.alerts[0].location, null);
  assert.equal(restored.sessions[0].endPosition, null);
  assert.equal("location" in restored.sessions[0], false);
});
test("simulador separa perda de fix de falha de rádio e mantém o dispositivo real sem posições inventadas", () => {
  const { engine, device } = setup();
  const sim = engine.registerDevice({ id: "SIM-1", name: "Simulado", source: "simulated" }, "Teste");
  engine.tick(now);
  assert.equal(device.lastGpsFix, null);
  assert.ok(sim.lastGpsFix);
  sim.faults = ["gps-no-fix"];
  engine.tick(now + 3000);
  assert.equal(sim.gpsReport?.fix, false);
  assert.equal(sim.lastSeen, new Date(now + 3000).toISOString());
  assert.ok(sim.lastGpsFix);
  sim.faults = ["offline"];
  engine.tick(now + 6000);
  assert.equal(sim.lastSeen, new Date(now + 3000).toISOString());
  sim.faults = [];
  engine.tick(now + 9000);
  assert.equal(sim.gpsReport?.fix, true);
});
test("GPS com hora incoerente com o uplink é rejeitado", () => {
  const { device } = setup();
  assert.equal(
    telemetrySchema.safeParse({
      id: randomUUID(),
      deviceId: device.id,
      timestamp: new Date(now).toISOString(),
      rssi: -80,
      gps: fix(now + 120000),
    }).success,
    false,
  );
});
