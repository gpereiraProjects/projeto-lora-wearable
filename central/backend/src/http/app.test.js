import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { WebSocket } from "ws";
import { Engine } from "../domain/engine.js";
import { Auth } from "./auth.js";
import { Store } from "../persistence/store.js";
import { createApplication } from "./app.js";
import { startTtnMqtt } from "../ttn/ttnMqtt.js";
async function fixture() {
  const engine = new Engine();
  engine.seed();
  const real = engine.registerDevice(
    { id: "REAL-1", name: "Wearable de ensaio", source: "real", devEui: "0011223344556677" },
    "Teste",
  );
  engine.assignDevice("T-1", real.id);
  const simulated = engine.registerDevice({ id: "SIM-1", name: "Simulado A", source: "simulated" }, "Teste");
  engine.registerDevice({ id: "SIM-2", name: "Simulado B", source: "simulated" }, "Teste");
  engine.assignDevice("T-2", simulated.id);
  const auth = new Auth(engine.technicians, "test-password");
  const runtime = createApplication(engine, new Store(true), auth);
  await new Promise((resolve) =>
    runtime.server.listen(0, "127.0.0.1", resolve),
  );
  const port = runtime.server.address().port,
    base = "http://127.0.0.1:" + port;
  async function call(path, body, cookie = "") {
    return fetch(base + "/api/" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async function login(email) {
    const r = await call("auth/login", { email, password: "test-password" });
    assert.equal(r.status, 200);
    return r.headers.get("set-cookie").split(";")[0];
  }
  async function close() {
    runtime.closeSockets();
    await new Promise((resolve) => runtime.server.close(() => resolve()));
  }
  return { engine, runtime, base, call, login, close };
}

test("DELETE wearable requires operator, preserves technician/work and rejects subsequent TTN uplinks", async () => {
  const f = await fixture();
  try {
    const operator = await f.login("operador@guardian.local");
    const technician = await f.login("tecnico1@guardian.local");
    const remove = (cookie) => fetch(f.base + "/api/devices/REAL-1", { method: "DELETE", headers: { cookie } });
    assert.equal((await remove("")).status, 401);
    assert.equal((await remove(technician)).status, 403);
    f.engine.startSession("T-1", { task: f.engine.tasks[0].id, site: "Local", durationMinutes: 60 });
    const response = await remove(operator);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.ok(!result.state.devices.some((item) => item.id === "REAL-1"));
    assert.equal(result.state.sessions[0].deviceId, null);
    assert.ok(result.state.technicians.some((item) => item.id === "T-1"));
    assert.equal((await f.call("auth/me", undefined, technician)).status, 200);
    await assert.rejects(f.runtime.ingestTtnUplink({ end_device_ids: { dev_eui: "0011223344556677" },
      uplink_message: { f_port: 3, frm_payload: Buffer.from("010400030000000000000000024edafcff748b9c48480200", "hex").toString("base64") } }),
      { ttnReason: "unknown-device" });
    assert.equal((await remove(operator)).status, 404);
  } finally { await f.close(); }
});

test("DELETE technician requires operator, removes dependencies, revokes sessions and preserves wearable", async () => {
  const f = await fixture();
  try {
    const operator = await f.login("operador@guardian.local");
    const technician = await f.login("tecnico1@guardian.local");
    const remove = (cookie, id = "T-1") => fetch(f.base + "/api/technicians/" + id, { method: "DELETE", headers: { cookie } });
    assert.equal((await remove("")).status, 401);
    assert.equal((await remove(technician)).status, 403);
    const work = f.engine.startSession("T-1", { task: f.engine.tasks[0].id, site: "Local privado", durationMinutes: 60 });
    f.engine.alerts.push({ id: "owned-alert", technicianId: "T-1", sessionId: work.id, deviceId: "REAL-1", events: [{ detail: "Privado" }] });
    f.engine.deviceRequests.push({ incidentId: "owned-alert" });
    f.engine.telemetry.push({ id: randomUUID(), deviceId: "REAL-1", timestamp: work.startedAt });
    const other = { id: randomUUID(), deviceId: "REAL-1", timestamp: "2000-01-01T00:00:00Z" };
    f.engine.telemetry.push(other);
    const response = await remove(operator);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.removed.works, 1);
    assert.equal(result.removed.incidents, 1);
    assert.equal(result.removed.devicesReleased, 1);
    assert.ok(!result.state.technicians.some((item) => item.id === "T-1"));
    assert.equal(f.engine.sessions.length, 0);
    assert.equal(f.engine.alerts.length, 0);
    assert.equal(f.engine.deviceRequests.length, 0);
    assert.deepEqual(f.engine.telemetry, [other]);
    assert.equal(f.engine.devices.find((item) => item.id === "REAL-1").devEui, "0011223344556677");
    assert.equal((await f.call("auth/me", undefined, technician)).status, 401);
    assert.equal((await f.call("auth/login", { email: "tecnico1@guardian.local", password: "test-password" })).status, 401);
    assert.equal((await remove(operator)).status, 404);
  } finally { await f.close(); }
});

test("failed deletion persistence restores engine and keeps technician session valid", async () => {
  const f = await fixture();
  try {
    const operator = await f.login("operador@guardian.local");
    const technician = await f.login("tecnico1@guardian.local");
    const before = structuredClone(f.engine.snapshot());
    // Force persistence failure inside the serialized mutation.
    const original = Store.prototype.save;
    Store.prototype.save = async function (...args) { if (args[3]) throw new Error("storage unavailable"); return original.apply(this, args); };
    try {
      const response = await fetch(f.base + "/api/technicians/T-1", { method: "DELETE", headers: { cookie: operator } });
      assert.equal(response.status, 503);
      assert.deepEqual(f.engine.snapshot(), before);
      assert.equal((await f.call("auth/me", undefined, technician)).status, 200);
    } finally { Store.prototype.save = original; }
  } finally { await f.close(); }
});

test("ingestão TTN associa os eventos FPort 3 ao dispositivo registado pelo DevEUI", async () => {
  const f = await fixture();
  try {
    const device = f.engine.devices.find((item) => item.source === "real");
    const devEui = "0102030405060708";
    f.engine.bindDevice(device.id, devEui, "Teste");
    f.engine.bindTtnDevice(device.id, "wearable-teste");

    function receive(hex, identity = devEui) {
      return f.runtime.ingestTtnUplink({
        end_device_ids: { dev_eui: identity },
        uplink_message: { f_port: 3, frm_payload: Buffer.from(hex, "hex").toString("base64") },
      });
    }

    const heartbeat = "010400030000000000000000024edafcff748b9c48480200";
    const cancelled = "010301010000002900000000024edafcff748b9c00000202";
    const alarm = "010202030000002a00000000024edafcff748b9c76480200";
    const reset = "010500030000002a00000000024edafcff748b9c76480200";
    await assert.rejects(receive(heartbeat, "1111111111111111"), /DevEUI não associado/);
    assert.deepEqual(await receive(heartbeat), { ok: true, duplicate: false, event_type: "heartbeat", event_id: null });
    assert.equal(f.engine.telemetry.at(-1).deviceId, device.id);
    assert.equal(f.engine.telemetry.at(-1).bpm_mean, 72);
    await receive(cancelled);
    assert.equal(f.engine.telemetry.at(-1).cancel_elapsed_s, 2);
    assert.equal(f.engine.alerts.length, 0);

    await receive(alarm);
    assert.deepEqual(await receive(alarm), { ok: true, duplicate: true, event_type: "automatic_alarm", event_id: 42 });
    assert.equal(f.engine.alerts.length, 1);
    const incident = f.engine.alerts[0];
    assert.equal(incident.eventId, 42);
    assert.equal(incident.cardiac_change_detected, true);
    assert.equal(incident.location.longitude, -9.1393);
    assert.equal(f.engine.telemetry.at(-1).bpm_mean, 118);

    f.engine.acknowledge(incident.id, "Teste");
    f.engine.prepareResetNormal(incident.id, "Teste");
    f.engine.setResetNormalStatus(incident.id, "queued");
    await receive(reset);
    assert.equal(incident.resetRequest.status, "confirmed");
    assert.equal(incident.resolvedAt, null);
  } finally {
    await f.close();
  }
});

test("uplink MQTT TTN cria uma emergência real uma única vez", async () => {
  const f = await fixture();
  const client = new EventEmitter();
  client.subscribe = (topic, _options, callback) => callback(null, [{ topic, qos: 0 }]);
  client.end = () => {};
  const device = f.engine.devices.find((item) => item.source === "real");
  const devEui = "0102030405060708";
  f.engine.bindDevice(device.id, devEui, "Teste");
  const subscriber = startTtnMqtt({
    env: {
      TTN_MQTT_ENABLED: "true",
      TTN_MQTT_URL: "mqtts://eu1.cloud.thethings.network:8883",
      TTN_APPLICATION_ID: "grupo4-pratica2",
      TTN_MQTT_API_KEY: "test-key",
    },
    connect: () => client,
    ingest: f.runtime.ingestTtnUplink,
    onDiagnostics: f.runtime.setTtnDiagnostics,
    logger: { log: () => {}, error: () => {} },
  });
  try {
    client.emit("connect");
    const envelope = {
      end_device_ids: { application_ids: { application_id: "grupo4-pratica2" }, device_id: "lilygo-teste", dev_eui: devEui },
      received_at: "2026-11-23T12:00:00.000Z",
      uplink_message: { f_port: 3, frm_payload: Buffer.from("010202030000002a00000000024edafcff748b9c76480200", "hex").toString("base64") },
    };
    const topic = "v3/grupo4-pratica2@ttn/devices/lilygo-teste/up";
    client.emit("message", topic, Buffer.from(JSON.stringify(envelope)));
    await new Promise(setImmediate);
    assert.equal(f.engine.alerts.length, 1);
    const operator = await f.login("operador@guardian.local");
    const technician = await f.login("tecnico2@guardian.local");
    async function readDiagnostics(cookie) {
      return (await (await f.call("state", undefined, cookie)).json()).ttnDiagnostics;
    }
    const diagnostics = await readDiagnostics(operator);
    assert.equal(diagnostics.connection, "subscribed");
    assert.equal(diagnostics.lastUplink.status, "accepted");
    assert.equal(diagnostics.lastAccepted.devEui, devEui);
    assert.equal(diagnostics.lastAccepted.event_type, "automatic_alarm");
    assert.equal(diagnostics.lastAccepted.event_id, 42);
    const state = await (await f.call("state", undefined, operator)).json();
    const latest = state.devices.find((item) => item.id === device.id).latest;
    assert.equal(latest.bpm_valid, true);
    assert.equal(latest.bpm_mean, 118);
    assert.equal(latest.bpm_reference, 72);
    assert.equal(await readDiagnostics(technician), undefined);
    const unknown = { ...envelope, end_device_ids: { ...envelope.end_device_ids, dev_eui: "1111111111111111" } };
    client.emit("message", topic, Buffer.from(JSON.stringify(unknown)));
    await new Promise(setImmediate);
    const unknownReport = (await readDiagnostics(operator)).lastRejected;
    assert.equal(unknownReport.reason, "unknown-device");
    assert.equal(unknownReport.event_type, "automatic_alarm");
    assert.equal(unknownReport.event_id, 42);
    const invalid = { ...envelope, uplink_message: { f_port: 3, frm_payload: "AQ==" } };
    client.emit("message", topic, Buffer.from(JSON.stringify(invalid)));
    await new Promise(setImmediate);
    const invalidReport = (await readDiagnostics(operator)).lastRejected;
    assert.equal(invalidReport.reason, "invalid-payload");
    assert.equal(invalidReport.event_type, null);
    assert.equal(invalidReport.event_id, null);
    assert.equal(f.engine.alerts[0].deviceId, device.id);
    assert.equal(f.engine.alerts[0].createdAt, envelope.received_at);
    client.emit("message", topic, Buffer.from(JSON.stringify(envelope)));
    await new Promise(setImmediate);
    assert.equal(f.engine.alerts.length, 1);
    const afterDuplicate = await readDiagnostics(operator);
    assert.equal(afterDuplicate.lastUplink.status, "duplicate");
    assert.equal(afterDuplicate.lastUplink.event_type, "automatic_alarm");
    assert.equal(afterDuplicate.lastUplink.event_id, 42);
    assert.deepEqual(afterDuplicate.lastAccepted, diagnostics.lastAccepted);
    assert.deepEqual(afterDuplicate.counts, { received: 4, accepted: 1, rejected: 2, duplicate: 1 });
    assert.deepEqual(afterDuplicate.log.map(({ status }) => status), ["duplicate", "rejected", "rejected", "accepted"]);
  } finally {
    subscriber.stop();
    await f.close();
  }
});

test("terminar a simulação devolve o Excel e publica o estado sem os dados do ensaio", async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const cookie = await f.login("operador@guardian.local");
  const start = await f.call("simulation/start", {}, cookie);
  assert.equal(start.status, 201);
  const { id } = await start.json();
  const device = f.engine.devices.find((item) => item.simulationRunId === id);
  assert.equal((await f.call(`simulator/${device.id}/event`, { event_type: "manual_sos" }, cookie)).status, 201);

  const finished = await f.call(`simulation/${id}/stop`, {}, cookie);
  assert.equal(finished.status, 200);
  assert.match(finished.headers.get("content-type"), /spreadsheetml\.sheet/);
  const workbook = Buffer.from(await finished.arrayBuffer());
  assert.equal(workbook.subarray(0, 2).toString(), "PK");

  const state = await (await f.call("state", undefined, cookie)).json();
  assert.equal(state.enterpriseSimulation, null);
  assert.equal(state.lastSimulationReportId, id);
  assert.deepEqual(state.devices.map((device) => device.id).sort(), ["REAL-1", "SIM-1", "SIM-2"]);
  assert.equal(state.sessions.length, 0);
  assert.equal(state.alerts.length, 0);
  assert.equal(state.telemetry.length, 0);
  assert.equal((await f.call(`simulation/${id}/stop`, {}, cookie)).status, 404);
  const report = await f.call(`simulation/${id}/report`, undefined, cookie);
  assert.equal(report.status, 200);
  assert.deepEqual(Buffer.from(await report.arrayBuffer()), workbook);
  const technician = await f.login("tecnico2@guardian.local");
  assert.equal((await f.call(`simulation/${id}/report`, undefined, technician)).status, 403);
});

test('drone API requires operator; approval never enables execution', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.call('drone/status')).status, 401);
    const tech = await f.login('tecnico2@guardian.local');
    const operator = await f.login('operador@guardian.local');
    assert.equal((await f.call('drone/status', undefined, tech)).status, 403);
    assert.equal((await f.call('drone/missions', {destination:{latitude:40,longitude:-8,relativeAltitudeM:10}}, tech)).status, 403);
    const status = await (await f.call('drone/status', undefined, operator)).json();
    assert.equal(status.readOnly, true);
    assert.equal(status.enabled, false);
    const response = await f.call('drone/missions', {destination:{latitude:40,longitude:-8,relativeAltitudeM:10}}, operator);
    assert.equal(response.status, 201);
    const mission = await response.json();
    assert.equal((await f.call(`drone/missions/${mission.id}/approve`, {confirmation:`APROVAR SIMULACAO ${mission.id}`}, operator)).status, 400);
    assert.equal((await f.call(`drone/missions/${mission.id}/execute`, {}, operator)).status, 501);
  } finally { await f.close(); }
});

test("o operador cria uma conta de técnico que pode iniciar trabalho imediatamente", async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const operator = await f.login("operador@guardian.local");
  const technician = await f.login("tecnico2@guardian.local");
  const password = randomUUID();
  const input = { name: "  Ana Gomes ", email: "  ANA.GOMES@example.test  ", password };

  assert.equal((await f.call("technicians", input)).status, 401);
  assert.equal((await f.call("technicians", input, technician)).status, 403);
  assert.equal((await f.call("technicians", { ...input, role: "operator" }, operator)).status, 400);
  assert.equal((await f.call("technicians", { ...input, password: "curta" }, operator)).status, 400);
  const response = await f.call("technicians", input, operator);
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.deepEqual(created, { id: created.id, name: "Ana Gomes", email: "ana.gomes@example.test" });
  assert.equal((await f.call("technicians", { ...input, email: created.email }, operator)).status, 409);

  const login = await f.call("auth/login", { email: created.email, password });
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { id: created.id, name: created.name, role: "technician", technicianId: created.id });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const work = await f.call("work/start", {
    operationId: randomUUID(), task: f.engine.tasks[0].id, durationMinutes: 45,
    site: "Local de trabalho", plannedLocation: { latitude: 40.1, longitude: -8.1 },
  }, cookie);
  assert.equal(work.status, 200);
  assert.equal((await work.json()).work.technicianId, created.id);
});

test("API exige login e separa permissões de técnico e operador", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.call("state")).status, 401);
    const tech = await f.login("tecnico2@guardian.local"),
      operator = await f.login("operador@guardian.local");
    assert.equal((await f.call("tasks", { name: "Inspeção" }, tech)).status, 403);
    const created = await f.call("tasks", { name: "Inspeção" }, operator);
    assert.equal(created.status, 201);
    const task = await created.json();
    assert.equal((await f.call("tasks", { name: "INSPEÇÃO" }, operator)).status, 409);
    assert.equal(
      (await f.call("simulator/running", { running: false }, tech)).status,
      403,
    );
    const state = await (await f.call("state", undefined, tech)).json();
    assert.equal(state.technicians.length, 1);
    assert.equal(state.devices.length, 1);
    assert.equal(state.devices[0].id, f.engine.technicians[1].deviceId);
    assert.deepEqual(state.tasks.find((item) => item.id === task.id), task);
    assert.equal(
      (
        await f.call(
          "work/start",
          {
            operationId: randomUUID(),
            task: task.id,
            site: "Poste 1",
            durationMinutes: 60,
          },
          tech,
        )
      ).status,
      200,
    );
    assert.equal((await f.call("work/start", {}, operator)).status, 403);
    assert.equal(
      (await (await f.call("state", undefined, operator)).json()).sessions
        .length,
      1,
    );
    assert.equal((await f.call("auth/logout", {}, tech)).status, 200);
    assert.equal((await f.call("state", undefined, tech)).status, 401);
  } finally {
    await f.close();
  }
});
test("WebSocket autenticado divulga apenas dados do próprio técnico", async () => {
  const f = await fixture();
  let socket;
  try {
    const cookie = await f.login("tecnico2@guardian.local");
    socket = new WebSocket(f.base.replace("http:", "ws:") + "/ws", {
      headers: { cookie },
    });
    const message = await new Promise((resolve, reject) => {
      socket.once("message", (d) => resolve(d.toString()));
      socket.once("error", reject);
    });
    const data = JSON.parse(message).data;
    assert.equal(data.devices.length, 1);
    assert.equal(data.technicians[0].id, "T-2");
    assert.equal(data.ttnDiagnostics, undefined);
    const next = new Promise((resolve) => socket.once("message", (value) => resolve(JSON.parse(value))));
    f.runtime.setTtnDiagnostics({ connection: "subscribed" });
    f.runtime.publish();
    const nextMessage = await next;
    assert.equal(nextMessage.type, "snapshot");
    assert.equal(nextMessage.data.ttnDiagnostics, undefined);
    socket.close();
  } finally {
    socket?.terminate();
    await f.close();
  }
});
test("cenário e confirmação simulada não podem atuar no dispositivo real", async () => {
  const f = await fixture();
  try {
    const cookie = await f.login("operador@guardian.local");
    const real = f.engine.devices.find((d) => d.source === "real");
    assert.equal(
      (
        await f.call(
          "simulator/scenario",
          { deviceIds: [real.id], faults: ["fall"] },
          cookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (await f.call("simulator/" + real.id + "/confirm", {}, cookie)).status,
      400,
    );
    assert.deepEqual(real.faults, []);
  } finally {
    await f.close();
  }
});
test("falha de persistência reverte a alteração em memória", async () => {
  const f = await fixture();
  try {
    const before = structuredClone(f.engine.snapshot());
    const runtime = createApplication(
      f.engine,
      {
        save: async () => {
          throw new Error("Sem base de dados");
        },
      },
      new Auth(f.engine.technicians, "test-password"),
    );
    await assert.rejects(
      runtime.change(() => {
        f.engine.running = false;
      }),
    );
    assert.deepEqual(f.engine.snapshot(), before);
    runtime.closeSockets();
  } finally {
    await f.close();
  }
});
test("origens externas são rejeitadas", async () => {
  const f = await fixture();
  try {
    const r = await fetch(f.base + "/api/auth/login", {
      method: "POST",
      headers: {
        Origin: "https://other.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: "operador@guardian.local",
        password: "test-password",
      }),
    });
    assert.equal(r.status, 403);
  } finally {
    await f.close();
  }
});
test("endpoints HTTP de uplink não estão expostos", async () => {
  const f = await fixture();
  try {
    const cookie = await f.login("operador@guardian.local");
    for (const path of ["ttn", "webhook", "chirpstack"]) {
      const response = await fetch(`${f.base}/api/ingest/${path}`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: "{}" });
      assert.equal(response.status, 404);
    }
  } finally {
    await f.close();
  }
});
test("API permite associação apenas ao operador e exige DevEUI válido e único", async () => {
  const f = await fixture();
  try {
    const operator = await f.login("operador@guardian.local"),
      technician = await f.login("tecnico2@guardian.local"),
      real = f.engine.devices.find((d) => d.source === "real");
    assert.equal(
      (
        await f.call(
          "devices/" + real.id + "/identity",
          { devEui: "0102030405060708" },
          technician,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await f.call(
          "devices/" + real.id + "/identity",
          { devEui: "01:02:03:04:05:06:07:08" },
          operator,
        )
      ).status,
      200,
    );
    assert.equal(real.devEui, "0102030405060708");
    const registration = { id: "PROTO-B", name: "Protótipo B", source: "real" };
    assert.equal((await f.call("devices", registration, operator)).status, 400);
    assert.equal((await f.call("devices", { ...registration, devEui: "inválido" }, operator)).status, 400);
    assert.equal(
      (
        await f.call(
          "devices",
          {
            id: "PROTO-B",
            name: "Protótipo B",
            source: "real",
            devEui: "1020304050607080",
          },
          operator,
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await f.call(
          "devices",
          {
            id: "DUP",
            name: "Duplicado",
            source: "real",
            devEui: "0102030405060708",
          },
          operator,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await f.call(
          "technicians/T-2/device",
          { deviceId: "PROTO-B" },
          technician,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await f.call(
          "technicians/T-2/device",
          { deviceId: "PROTO-B" },
          operator,
        )
      ).status,
      200,
    );
    const state = await (await f.call("state", undefined, technician)).json();
    assert.equal(state.devices[0].id, "PROTO-B");
  } finally {
    await f.close();
  }
});
test("API do novo simulador separa dispositivos, eventos e incidentes FPort 3", async () => {
  const f = await fixture();
  try {
    const operator = await f.login("operador@guardian.local");
    const real = f.engine.devices.find((d) => d.source === "real");
    const simulated = f.engine.devices.filter((d) => d.source === "simulated");
    const first = simulated[0];
    assert.equal((await f.call(`simulator/${real.id}/event`, { event_type: "manual_sos" }, operator)).status, 400);
    assert.equal((await f.call("settings/contact", { minutes: 90 }, operator)).status, 200);
    assert.equal(f.engine.contactMissingMinutes, 90);
    const configured = { ...first.simulation, gps_valid: false, bpm_valid: false, utc_valid: false };
    assert.equal((await f.call(`simulator/${first.id}/configure`, configured, operator)).status, 200);
    assert.equal((await f.call(`simulator/${first.id}/event`, { event_type: "cancelled", fall_detected: true, cancel_elapsed_s: 3 }, operator)).status, 201);
    assert.equal(f.engine.alerts.length, 0);
    const result = await f.call(`simulator/${first.id}/event`, { event_type: "manual_sos" }, operator);
    assert.equal(result.status, 201);
    const event = await result.json();
    assert.equal(event.gps_valid, false);
    assert.equal(event.latitude, null);
    assert.equal(event.bpm_mean, null);
    assert.equal(event.event_time_utc, null);
    assert.equal(f.engine.alerts.length, 1);
    assert.equal(f.engine.alerts[0].status, "emergency");
    assert.equal((await f.call(`simulator/${first.id}/event`, { event_type: "cancelled" }, operator)).status, 400);
    assert.equal((await f.call(`simulator/${first.id}/restart`, {}, operator)).status, 200);
    assert.equal((await f.call(`simulator/${first.id}/event`, { event_type: "heartbeat" }, operator)).status, 201);
    assert.equal(f.engine.alerts.length, 1);
    assert.equal(simulated[1].latest, null);
  } finally { await f.close(); }
});
