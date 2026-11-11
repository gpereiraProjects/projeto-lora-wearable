import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { devEuiSchema, deviceInputSchema } from "./domain/contracts.js";
import { Engine } from "./engine.js";
import {
  NormalizedWebhookAdapter,
  ChirpStackUplinkAdapter,
} from "./adapters.js";
import { userSnapshot } from "./app.js";
const A = "0102030405060708",
  B = "1020304050607080";
function setup() {
  const e = new Engine();
  e.seed();
  const real = e.devices.find((d) => d.source === "real");
  e.bindDevice(real.id, A, "Operador");
  const second = e.registerDevice(
    { id: "PROTO-B", name: "Segundo protótipo", source: "real", devEui: B },
    "Operador",
  );
  return { e, real, second };
}
function normalized(devEui, id = randomUUID(), extra = {}) {
  return new NormalizedWebhookAdapter().decode({
    devEui,
    id,
    timestamp: new Date().toISOString(),
    rssi: -80,
    ...extra,
  });
}
function chirp(devEui = A, object = {}) {
  return {
    deduplicationId: randomUUID(),
    time: new Date().toISOString(),
    deviceInfo: { devEui, applicationId: "test-app" },
    fCnt: 42,
    fPort: 1,
    rxInfo: [{ rssi: -90 }, { rssi: -75 }],
    object,
  };
}
test("DevEUI canónico e exclusivo; simulados e segredos não entram no registo", () => {
  const { e } = setup();
  assert.equal(devEuiSchema.parse("01:02:03:04:05:06:07:08"), A);
  assert.equal(devEuiSchema.safeParse("PROTO-01").success, false);
  assert.throws(
    () =>
      e.registerDevice(
        {
          id: "DUP",
          name: "Duplicado",
          source: "real",
          devEui: "01-02-03-04-05-06-07-08",
        },
        "Operador",
      ),
    /já associado/,
  );
  assert.throws(() =>
    e.registerDevice(
      { id: "SIM", name: "Simulado", source: "simulated", devEui: A },
      "Operador",
    ),
  );
  assert.equal(
    deviceInputSchema.safeParse({
      id: "SECRET",
      name: "Teste",
      source: "real",
      appKey: "secret",
    }).success,
    false,
  );
});
test("cada uplink é encaminhado pelo DevEUI, não por um nome ou ID arbitrário", () => {
  const { e, real, second } = setup();
  e.ingestUplink(normalized(A, randomUUID(), { heartRate: 75 }));
  e.ingestUplink(normalized(B, randomUUID(), { heartRate: 95 }));
  assert.equal(real.latest?.heartRate, 75);
  assert.equal(second.latest?.heartRate, 95);
  assert.equal(real.latest?.deviceId, real.id);
  assert.equal(second.latest?.deviceId, second.id);
  assert.throws(
    () => e.ingestUplink(normalized(A, randomUUID(), { deviceId: second.id })),
    /não corresponde/,
  );
  assert.throws(
    () => e.ingestUplink(normalized("FFFFFFFFFFFFFFFF")),
    /não associado/,
  );
  assert.equal(e.telemetry.length, 2);
});
test("retransmissões não duplicam e UUID igual em protótipos distintos não perde dados", () => {
  const { e } = setup(),
    id = randomUUID();
  const first = normalized(A, id);
  e.ingestUplink(first);
  e.ingestUplink(normalized(A, id));
  e.ingestUplink(normalized(B, id));
  assert.equal(e.telemetry.length, 2);
  assert.notEqual(e.telemetry[0].id, e.telemetry[1].id);
  const restored = new Engine();
  restored.restore(JSON.parse(JSON.stringify(e.snapshot())));
  restored.ingestUplink(first);
  assert.equal(restored.telemetry.length, 2);
});
test("ChirpStack usa identidade/hora/RSSI do envelope e ignora identidade no payload", () => {
  const { e, real, second } = setup(),
    body = chirp(A, {
      deviceId: second.id,
      devEui: B,
      id: randomUUID(),
      timestamp: "2000-01-01T00:00:00.000Z",
      rssi: 0,
      heartRate: 85,
    });
  const adapter = new ChirpStackUplinkAdapter(),
    received = adapter.decode(body);
  e.ingestUplink(received);
  assert.equal(real.latest?.heartRate, 85);
  assert.equal(real.latest?.rssi, -75);
  assert.equal(real.latest?.timestamp, new Date(body.time).toISOString());
  assert.equal(real.latest?.radio?.fCnt, 42);
  assert.equal(second.latest, null);
  e.ingestUplink(adapter.decode(body));
  assert.equal(e.telemetry.length, 1);
  assert.throws(() => adapter.decode({ ...body, object: undefined }));
  assert.throws(() => adapter.decode({ ...body, rxInfo: [] }));
});
test("restrição da aplicação ChirpStack é respeitada quando configurada", () => {
  const before = process.env.CHIRPSTACK_APPLICATION_ID;
  process.env.CHIRPSTACK_APPLICATION_ID = "allowed-app";
  try {
    assert.throws(
      () => new ChirpStackUplinkAdapter().decode(chirp()),
      /não autorizada/,
    );
  } finally {
    if (before === undefined) delete process.env.CHIRPSTACK_APPLICATION_ID;
    else process.env.CHIRPSTACK_APPLICATION_ID = before;
  }
});
test("associação a técnico é exclusiva e não pode mudar durante trabalho ativo", () => {
  const { e, real, second } = setup();
  const tech = e.technicians.find((t) => t.deviceId === real.id),
    other = e.technicians.find((t) => t.id !== tech.id);
  assert.throws(() => e.assignDevice(other.id, real.id), /já atribuído/);
  const s = e.startSession(tech.id, {
    operationId: randomUUID(),
    task: "height",
    site: "Ensaio",
    responsibleId: "R-1",
    durationMinutes: 60,
  });
  assert.throws(() => e.assignDevice(tech.id, second.id), /Termina/);
  assert.throws(
    () => e.bindDevice(real.id, "0011223344556677", "Operador"),
    /Termina/,
  );
  e.updateSession(tech.id, s.id, {
    operationId: randomUUID(),
    expectedVersion: 1,
    action: "finish",
  });
  e.assignDevice(tech.id, second.id);
  assert.equal(tech.deviceId, second.id);
  e.assignDevice(tech.id, null);
  assert.throws(
    () =>
      e.startSession(tech.id, {
        operationId: randomUUID(),
        task: "height",
        site: "Ensaio",
        responsibleId: "R-1",
        durationMinutes: 60,
      }),
    /Associa primeiro/,
  );
});
test("trocar DevEUI limpa estado ao vivo, preserva histórico e DevEUI do incidente", () => {
  const { e, real } = setup();
  e.ingestUplink(normalized(A, randomUUID(), { sos: true }));
  const a = e.alerts[0];
  e.bindDevice(real.id, "0011223344556677", "Operador");
  assert.equal(real.latest, null);
  assert.equal(real.lastSeen, null);
  assert.equal(real.lastGpsFix, null);
  assert.equal(e.telemetry.length, 1);
  assert.equal(a.devEui, A);
  assert.equal(real.identityHistory?.length, 2);
  assert.throws(() => e.ingestUplink(normalized(A)), /não associado/);
});
test("nova atribuição não divulga ao técnico leituras anteriores de outro utilizador", () => {
  const { e, second } = setup(),
    tech = e.technicians[0],
    now = Date.now();
  e.ingestUplink(normalized(B, randomUUID(), { sos: true }));
  e.assignDevice(tech.id, second.id, now + 1000);
  const snapshot = userSnapshot(e.snapshot(), {
    id: tech.id,
    name: tech.name,
    role: "technician",
    technicianId: tech.id,
  });
  assert.equal(snapshot.telemetry.length, 0);
  assert.equal(snapshot.alerts.length, 0);
  assert.equal(snapshot.devices[0].latest, null);
});
test("registos antigos sem DevEUI não adivinham a identidade a partir do ID interno", () => {
  const e = new Engine();
  e.seed();
  const real = e.devices.find((d) => d.source === "real");
  assert.throws(() => e.ingestUplink(normalized(A)), /não associado/);
  assert.throws(
    () =>
      e.startSession(e.technicians[0].id, {
        operationId: randomUUID(),
        task: "ground",
        site: "Teste",
        responsibleId: "R-1",
        durationMinutes: 60,
      }),
    /DevEUI/,
  );
  assert.equal(real.lastSeen, null);
});
