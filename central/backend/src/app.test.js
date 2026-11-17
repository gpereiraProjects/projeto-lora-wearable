import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { Engine } from "./engine.js";
import { Auth } from "./auth.js";
import { createApplication } from "./app.js";
async function fixture() {
  const engine = new Engine();
  engine.seed();
  const auth = new Auth(engine.technicians, "test-password");
  const runtime = createApplication(engine, { save: async () => {} }, auth);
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

test("API exige login e separa permissões de técnico e operador", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.call("state")).status, 401);
    const tech = await f.login("tecnico2@guardian.local"),
      operator = await f.login("operador@guardian.local");
    assert.equal(
      (await f.call("simulator/running", { running: false }, tech)).status,
      403,
    );
    const state = await (await f.call("state", undefined, tech)).json();
    assert.equal(state.technicians.length, 1);
    assert.equal(state.devices.length, 1);
    assert.equal(state.devices[0].id, f.engine.technicians[1].deviceId);
    assert.equal(
      (
        await f.call(
          "work/start",
          {
            operationId: randomUUID(),
            task: "height",
            site: "Poste 1",
            durationMinutes: 60,
            responsibleId: "R-1",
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
test("webhook valida token e recebe SOS/Estou bem do dispositivo real", async () => {
  const f = await fixture(),
    previous = process.env.INGEST_TOKEN;
  process.env.INGEST_TOKEN = "test-ingest-secret";
  try {
    const real = f.engine.devices.find((d) => d.source === "real"),
      tech = f.engine.technicians.find((t) => t.deviceId === real.id);
    f.engine.bindDevice(real.id, "0102030405060708", "Teste");
    f.engine.startSession(tech.id, {
      operationId: randomUUID(),
      task: "height",
      site: "Ensaio real",
      responsibleId: "R-1",
      durationMinutes: 60,
    });
    const uplink = {
      id: randomUUID(),
      deviceId: real.id,
      devEui: "0102030405060708",
      timestamp: new Date().toISOString(),
      rssi: -78,
      fall: true,
      sos: true,
      gps: {
        fix: true,
        latitude: 38.72,
        longitude: -9.14,
        capturedAt: new Date().toISOString(),
      },
    };
    const send = (token, body) =>
      fetch(f.base + "/api/ingest/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(body),
      });
    assert.equal((await send("wrong", uplink)).status, 401);
    assert.equal((await send("test-ingest-secret", uplink)).status, 202);
    assert.equal(f.engine.alerts.length, 2);
    assert.equal(f.engine.alerts[0].location?.source, "device");
    assert.equal(real.lastGpsFix?.latitude, 38.72);
    assert.equal(
      (
        await send("test-ingest-secret", {
          ...uplink,
          id: randomUUID(),
          timestamp: new Date().toISOString(),
          fall: false,
          sos: false,
          iAmOk: true,
        })
      ).status,
      202,
    );
    assert.equal(
      f.engine.alerts.find((a) => a.kind === "fall")?.status,
      "responded",
    );
    assert.equal(
      f.engine.alerts.find((a) => a.kind === "sos")?.status,
      "emergency",
    );
    assert.ok(f.engine.alerts.every((a) => !a.resolvedAt));
    assert.equal(
      (
        await send("test-ingest-secret", {
          ...uplink,
          id: randomUUID(),
          deviceId: "UNKNOWN",
        })
      ).status,
      400,
    );
  } finally {
    if (previous === undefined) delete process.env.INGEST_TOKEN;
    else process.env.INGEST_TOKEN = previous;
    await f.close();
  }
});
test("API permite associação apenas ao operador e recusa DevEUI duplicado", async () => {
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
test("endpoint ChirpStack encaminha dois protótipos e não aceita identidade do payload", async () => {
  const f = await fixture(),
    previous = process.env.INGEST_TOKEN;
  process.env.INGEST_TOKEN = "test-ingest-secret";
  try {
    const real = f.engine.devices.find((d) => d.source === "real");
    f.engine.bindDevice(real.id, "0102030405060708", "Teste");
    f.engine.registerDevice(
      { id: "PROTO-B", name: "B", source: "real", devEui: "1020304050607080" },
      "Teste",
    );
    const base = {
      time: new Date().toISOString(),
      fCnt: 1,
      fPort: 1,
      rxInfo: [{ rssi: -82 }],
    };
    const call = (devEui, heartRate, eventId = randomUUID()) =>
      fetch(f.base + "/api/ingest/chirpstack?event=up", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-ingest-secret",
        },
        body: JSON.stringify({
          ...base,
          deduplicationId: eventId,
          deviceInfo: { devEui, applicationId: "test-app" },
          object: { heartRate, deviceId: "FORGED" },
        }),
      });
    const eventId = randomUUID();
    assert.equal((await call("0102030405060708", 75, eventId)).status, 202);
    assert.equal((await call("0102030405060708", 75, eventId)).status, 202);
    assert.equal((await call("1020304050607080", 95)).status, 202);
    assert.equal(f.engine.telemetry.length, 2);
    assert.equal(real.latest?.heartRate, 75);
    assert.equal(
      f.engine.devices.find((d) => d.id === "PROTO-B")?.latest?.heartRate,
      95,
    );
    assert.equal((await call("FFFFFFFFFFFFFFFF", 80)).status, 400);
    assert.equal(
      (
        await fetch(f.base + "/api/ingest/chirpstack?event=join", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer test-ingest-secret",
          },
          body: "{}",
        })
      ).status,
      400,
    );
  } finally {
    if (previous === undefined) delete process.env.INGEST_TOKEN;
    else process.env.INGEST_TOKEN = previous;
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
