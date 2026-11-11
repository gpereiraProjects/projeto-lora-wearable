import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Engine } from "./engine.js";
import {
  profiles,
  telemetrySchema,
  startSessionSchema,
  sessionActionSchema,
} from "./domain/contracts.js";
const base = Date.now();
function setup() {
  const e = new Engine();
  e.devices = Array.from({ length: 3 }, (_, i) => ({
    id: "D-" + i,
    name: "Teste",
    source: i === 2 ? "real" : "simulated",
    latest: null,
    lastSeen: null,
    faults: [],
  }));
  e.seed();
  e.bindDevice("D-2", "0102030405060708", "Teste");
  return e;
}
function start(e, id = "T-1", task = "height", now = base) {
  return e.startSession(
    id,
    {
      operationId: randomUUID(),
      task,
      site: "Poste de ensaio",
      responsibleId: "R-1",
      durationMinutes: 60,
    },
    now,
  );
}
function reading(id = "D-0", extra = {}) {
  return telemetrySchema.parse({
    id: randomUUID(),
    deviceId: id,
    timestamp: new Date(base).toISOString(),
    heartRate: 80,
    heartRateQuality: "valid",
    battery: 85,
    rssi: -75,
    ...extra,
  });
}
test("falhas simultâneas isoladas e sem duplicar incidentes", () => {
  const e = setup();
  start(e);
  start(e, "T-2");
  e.devices[0].faults = ["fall", "sos"];
  e.devices[1].faults = ["low-battery", "high-heart-rate"];
  e.tick(base);
  assert.equal(e.alerts.length, 4);
  e.tick(base + 3000);
  assert.equal(e.alerts.length, 4);
  assert.equal(e.alerts.filter((a) => a.deviceId === "D-0").length, 2);
});
test("queda avisa de imediato, escala sem resposta e não fecha com recuperação", () => {
  const e = setup();
  start(e);
  e.ingest(reading("D-0", { fall: true }), base);
  const a = e.alerts[0];
  assert.equal(a.status, "awaiting-confirmation");
  e.tick(base + profiles.height.confirmationSeconds * 1000 + 1);
  assert.equal(a.status, "emergency");
  e.devices[0].faults = [];
  e.tick(base + 40000);
  assert.equal(a.resolvedAt, null);
  assert.equal(a.status, "emergency");
});
test("Estou bem mantém incidente para avaliação; SOS mantém prioridade", () => {
  const e = setup();
  start(e);
  e.ingest(reading("D-0", { fall: true, sos: true }), base);
  e.confirm("D-0", base + 1000);
  assert.equal(e.alerts.find((a) => a.kind === "fall")?.status, "responded");
  assert.equal(e.alerts.find((a) => a.kind === "sos")?.status, "emergency");
  e.tick(base + 40000);
  assert.equal(e.alerts.find((a) => a.kind === "fall")?.status, "responded");
  assert.ok(e.alerts.every((a) => a.resolvedAt === null));
});
test("encerramento exige acompanhamento e resultado; condição contínua não reabre", () => {
  const e = setup();
  start(e);
  e.devices[0].faults = ["fall"];
  e.tick(base);
  const a = e.alerts[0];
  assert.throws(() => e.close(a.id, "Confirmado falso alarme", "Operador"));
  e.acknowledge(a.id, "Operador", base);
  assert.throws(() => e.close(a.id, "", "Operador"));
  e.close(a.id, "Confirmado falso alarme", "Operador", base + 1000);
  e.tick(base + 2000);
  assert.equal(e.alerts.filter((a) => a.kind === "fall").length, 1);
  e.devices[0].faults = [];
  e.tick(base + 3000);
  e.devices[0].faults = ["fall"];
  e.tick(base + 4000);
  assert.equal(e.alerts.filter((a) => a.kind === "fall").length, 2);
});
test("imobilidade e valores cardíacos dependem da tarefa e da qualidade do sinal", () => {
  const e = setup();
  start(e, "T-1", "height");
  start(e, "T-2", "ground");
  e.ingest(
    reading("D-0", {
      immobileSeconds: 150,
      heartRate: 180,
      heartRateQuality: "poor",
    }),
    base,
  );
  e.ingest(reading("D-1", { immobileSeconds: 150, heartRate: 180 }), base);
  assert.ok(
    e.alerts.some((a) => a.deviceId === "D-0" && a.kind === "immobility"),
  );
  assert.ok(
    !e.alerts.some((a) => a.deviceId === "D-1" && a.kind === "immobility"),
  );
  assert.ok(
    !e.alerts.some((a) => a.deviceId === "D-0" && a.kind === "high-heart-rate"),
  );
  assert.ok(
    e.alerts.some((a) => a.deviceId === "D-1" && a.kind === "high-heart-rate"),
  );
});
test("offline é aviso distinto e apenas durante trabalho ativo; pausa não congela prazos", () => {
  const e = setup();
  e.tick(base + 61000);
  assert.ok(!e.alerts.some((a) => a.kind === "offline"));
  start(e, "T-3");
  e.running = false;
  const n = e.telemetry.length;
  e.tick(base + 61000);
  assert.equal(e.telemetry.length, n);
  assert.equal(e.alerts.find((a) => a.kind === "offline")?.status, "warning");
  e.ingest(
    reading("D-2", { timestamp: new Date(base + 62000).toISOString() }),
    base + 62000,
  );
  assert.equal(e.alerts.find((a) => a.kind === "offline")?.resolvedAt, null);
});
test("fim previsto pede ação e escala sem resposta; prolongar não apaga incidente", () => {
  const e = setup();
  const s = e.startSession(
    "T-1",
    {
      operationId: randomUUID(),
      task: "height",
      site: "Ensaio",
      responsibleId: "R-1",
      durationMinutes: 1,
    },
    base,
  );
  e.tick(base + 60001);
  const a = e.alerts.find((a) => a.kind === "overdue");
  assert.equal(a.status, "awaiting-confirmation");
  e.tick(base + 90002);
  assert.equal(a.status, "emergency");
  e.updateSession(
    "T-1",
    s.id,
    {
      operationId: randomUUID(),
      expectedVersion: 1,
      action: "extend",
      minutes: 30,
    },
    base + 91000,
  );
  assert.equal(a.resolvedAt, null);
});
test("ações são idempotentes; conflitos e mudanças por outro técnico são rejeitados", () => {
  const e = setup();
  const operationId = randomUUID();
  const input = {
    operationId,
    task: "height",
    site: "Ensaio",
    responsibleId: "R-1",
    durationMinutes: 60,
  };
  const s = e.startSession("T-1", input, base);
  assert.equal(e.startSession("T-1", input, base).id, s.id);
  assert.equal(e.sessions.length, 1);
  const change = {
    operationId: randomUUID(),
    expectedVersion: 1,
    action: "task",
    task: "ground",
  };
  e.updateSession("T-1", s.id, change, base + 1000);
  e.updateSession("T-1", s.id, change, base + 2000);
  assert.equal(s.version, 2);
  assert.equal(s.task, "ground");
  assert.throws(
    () =>
      e.updateSession(
        "T-1",
        s.id,
        { ...change, operationId: randomUUID() },
        base + 3000,
      ),
    /Conflito/,
  );
  assert.throws(() =>
    e.updateSession(
      "T-2",
      s.id,
      { ...change, expectedVersion: 2 },
      base + 4000,
    ),
  );
});
test("início offline mantém hora original e não permite localização móvel", () => {
  const e = setup();
  const input = {
    operationId: randomUUID(),
    occurredAt: new Date(base - 600000).toISOString(),
    task: "ground",
    site: "Sem rede",
    responsibleId: "R-1",
    durationMinutes: 60,
  };
  const s = e.startSession("T-1", input, base);
  assert.equal(s.startedAt, new Date(base - 600000).toISOString());
  assert.equal(s.lastMobileSyncAt, new Date(base).toISOString());
  assert.equal(
    startSessionSchema.safeParse({ ...input, location: null }).success,
    false,
  );
  assert.equal(
    sessionActionSchema.safeParse({
      operationId: randomUUID(),
      expectedVersion: 1,
      action: "location",
      location: { latitude: 40, longitude: -8 },
    }).success,
    false,
  );
});
test("contrato aceita apenas sensores disponíveis; null não é uma leitura normal", () => {
  assert.equal(telemetrySchema.safeParse({ heartRate: "85" }).success, false);
  const t = reading("D-0", { heartRate: null, battery: null });
  assert.equal(t.heartRate, null);
  assert.equal(t.temperature, undefined);
  assert.equal(
    telemetrySchema.safeParse({ ...t, acceleration: { x: 9, y: 0, z: 0 } })
      .success,
    false,
  );
});
test("pedidos reais ficam pendentes do adaptador; simulados identificados", () => {
  const e = setup();
  start(e);
  start(e, "T-3");
  e.ingest(reading("D-2", { fall: true }), base);
  e.ingest(reading("D-0", { fall: true }), base);
  assert.equal(
    e.deviceRequests.find((r) => r.deviceId === "D-2")?.delivery,
    "pending-adapter",
  );
  assert.equal(
    e.deviceRequests.find((r) => r.deviceId === "D-0")?.delivery,
    "simulated",
  );
});
test("restauro mantém trabalho, incidente e resposta sem perder o histórico", () => {
  const e = setup();
  start(e);
  e.ingest(reading("D-0", { fall: true }), base);
  e.confirm("D-0", base + 1000);
  const other = new Engine();
  other.restore(JSON.parse(JSON.stringify(e.snapshot())));
  assert.equal(other.sessions.length, 1);
  assert.equal(other.alerts[0].status, "responded");
  assert.equal(other.deviceRequests.length, 1);
});
test("resposta depois do prazo mantém a emergência", () => {
  const e = setup();
  start(e);
  e.ingest(reading("D-0", { fall: true }), base);
  e.confirm("D-0", base + 31000);
  assert.equal(e.alerts[0].status, "emergency");
  assert.ok(e.alerts[0].responseAt);
});
