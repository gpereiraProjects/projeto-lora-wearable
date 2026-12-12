import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { startTtnMqtt } from "./ttnMqtt.js";
import { createApplication, userSnapshot } from "../http/app.js";
import { Engine } from "../domain/engine.js";
import { Auth } from "../http/auth.js";
import { Store } from "../persistence/store.js";

const env = {
  TTN_MQTT_ENABLED: "true",
  TTN_MQTT_URL: "mqtts://eu1.cloud.thethings.network:8883",
  TTN_APPLICATION_ID: "grupo4-pratica2",
  TTN_MQTT_API_KEY: "test-key",
};

test("MQTT exposes validated event metadata and latest BPM through the operator snapshot without a socket", async () => {
  const engine = new Engine();
  engine.seed();
  engine.registerDevice({ id: "A", name: "Wearable A", source: "real", devEui: "0011223344556677" }, "Teste");
  const runtime = createApplication(engine, new Store(true), new Auth(engine.technicians, "test-password"));
  const client = new EventEmitter();
  client.end = () => {};
  let diagnostics;
  const subscriber = startTtnMqtt({ env, connect: () => client, ingest: runtime.ingestTtnUplink,
    onDiagnostics: (state) => { diagnostics = state; runtime.setTtnDiagnostics(state); },
    logger: { log() {}, error() {} } });
  const topic = "v3/grupo4-pratica2@ttn/devices/wearable/up";
  function envelope(type, id, validBpm = false) {
    const bytes = Buffer.alloc(24);
    bytes[0] = 1; bytes[1] = type; bytes.writeUInt32BE(id, 4);
    if (validBpm) { bytes[3] = 2; bytes[20] = 74; bytes[21] = 72; }
    return { end_device_ids: { application_ids: { application_id: env.TTN_APPLICATION_ID }, device_id: "wearable", dev_eui: "0011223344556677" },
      received_at: new Date(Date.now() + (type === 4 ? 1000 : 0)).toISOString(),
      uplink_message: { f_port: 3, frm_payload: bytes.toString("base64") } };
  }
  async function send(body) {
    client.emit("message", topic, Buffer.from(typeof body === "string" ? body : JSON.stringify(body)));
    await new Promise(setImmediate);
    await runtime.drain();
    return diagnostics.log[0];
  }
  try {
    const sos = envelope(1, 101, true);
    for (const status of ["accepted", "duplicate"]) {
      const report = await send(sos);
      assert.equal(report.status, status);
      assert.equal(report.event_type, "manual_sos");
      assert.equal(report.event_id, 101);
    }
    let latest = userSnapshot(engine.snapshot(), { role: "operator" }).devices[0].latest;
    assert.deepEqual([latest.bpm_valid, latest.bpm_mean, latest.bpm_reference], [true, 74, 72]);

    const heartbeat = await send(envelope(4, 0));
    assert.equal(heartbeat.status, "accepted");
    assert.equal(heartbeat.event_type, "heartbeat");
    assert.equal(heartbeat.event_id, null);
    latest = userSnapshot(engine.snapshot(), { role: "operator" }).devices[0].latest;
    assert.deepEqual([latest.bpm_valid, latest.bpm_mean, latest.bpm_reference], [false, null, null]);

    const invalid = envelope(1, 102, true);
    const bytes = Buffer.from(invalid.uplink_message.frm_payload, "base64");
    bytes[21] = 0; // 24 bytes descodificaveis, mas grupo BPM invalido no schema.
    invalid.uplink_message.frm_payload = bytes.toString("base64");
    for (const body of ["{", invalid]) {
      const report = await send(body);
      assert.equal(report.status, "rejected");
      assert.equal(report.event_type, null);
      assert.equal(report.event_id, null);
    }
    const unknown = envelope(1, 103);
    unknown.end_device_ids.dev_eui = "1111111111111111";
    const rejected = await send(unknown);
    assert.equal(rejected.reason, "unknown-device");
    assert.equal(rejected.event_type, "manual_sos");
    assert.equal(rejected.event_id, 103);
  } finally { subscriber.stop(); runtime.closeSockets(); }
});

test("forgetting wearable clears MQTT cache and future unknown identity remains a normal rejection", async () => {
  const client = new EventEmitter();
  client.end = () => {};
  let known = true, diagnostics;
  const subscriber = startTtnMqtt({ env, connect: () => client, onDiagnostics: (state) => { diagnostics = state; },
    logger: { log() {}, error() {} }, ingest: async () => {
      if (!known) throw Object.assign(new Error("unregistered wearable"), { ttnReason: "unknown-device" });
      return { duplicate: false };
    } });
  const message = Buffer.from(JSON.stringify({ end_device_ids: { application_ids: { application_id: "grupo4-pratica2" }, device_id: "wearable", dev_eui: "0011223344556677" }, uplink_message: { f_port: 3 } }));
  client.emit("message", "v3/grupo4-pratica2@ttn/devices/wearable/up", message);
  await new Promise(setImmediate);
  assert.equal(diagnostics.lastAccepted.devEui, "0011223344556677");
  known = false;
  subscriber.forgetDevice({ devEui: "0011223344556677", ttnDeviceId: "wearable" });
  assert.equal(diagnostics.lastAccepted, null);
  assert.deepEqual(diagnostics.log, []);
  client.emit("message", "v3/grupo4-pratica2@ttn/devices/wearable/up", message);
  await new Promise(setImmediate);
  assert.equal(diagnostics.lastRejected.reason, "unknown-device");
  assert.equal(diagnostics.counts.rejected, 1);
  assert.equal(diagnostics.counts.accepted, 1);
  subscriber.stop();
});

test("MQTT subscreve os uplinks e encaminha apenas FPort 3 da aplicação", async () => {
  const client = new EventEmitter();
  const subscriptions = [];
  const ingested = [];
  client.subscribe = (topic, options, callback) => {
    subscriptions.push({ topic, options });
    callback(null, [{ topic, qos: 0 }]);
  };
  client.end = () => { client.ended = true; };
  const logs = [];
  const diagnostics = [];
  const subscriber = startTtnMqtt({
    env,
    connect: (url, options) => {
      assert.equal(url, env.TTN_MQTT_URL);
      assert.equal(options.username, "grupo4-pratica2@ttn");
      assert.equal(options.password, "test-key");
      assert.equal(options.protocolVersion, 4);
      assert.equal(options.rejectUnauthorized, true);
      return client;
    },
    ingest: async (value) => ingested.push(value),
    onDiagnostics: (snapshot) => diagnostics.push(snapshot),
    logger: { log: () => {}, error: (...args) => logs.push(args) },
  });
  client.emit("connect");
  assert.equal(diagnostics.at(-1).connection, "subscribed");
  assert.ok(diagnostics.at(-1).lastConnectedAt);
  assert.deepEqual(subscriptions, [{
    topic: "v3/grupo4-pratica2@ttn/devices/+/up", options: { qos: 0 },
  }]);
  const topic = "v3/grupo4-pratica2@ttn/devices/lilygo-teste/up";
  const envelope = {
    end_device_ids: { application_ids: { application_id: "grupo4-pratica2" }, device_id: "lilygo-teste", dev_eui: "0102030405060708" },
    uplink_message: { f_port: 3, frm_payload: "AQ==" },
  };
  client.emit("message", topic, Buffer.from(JSON.stringify(envelope)));
  client.emit("message", topic, Buffer.from(JSON.stringify({ ...envelope, uplink_message: { f_port: 4 } })));
  client.emit("message", topic, Buffer.from(JSON.stringify({ ...envelope, end_device_ids: { ...envelope.end_device_ids, device_id: "outro" } })));
  client.emit("message", topic, Buffer.from("{"));
  await new Promise(setImmediate);
  assert.deepEqual(ingested, [envelope]);
  assert.equal(logs.length, 1);
  assert.ok(diagnostics.some(({ lastUplink }) => lastUplink?.reason === "unsupported-fport" && lastUplink.fPort === 4));
  assert.ok(diagnostics.some(({ lastUplink }) => lastUplink?.reason === "identity-mismatch"));
  const final = diagnostics.at(-1);
  assert.equal(final.lastUplink.reason, "invalid-json");
  assert.equal(final.lastRejected.reason, "invalid-json");
  assert.equal(final.lastAccepted.devEui, "0102030405060708");
  assert.deepEqual(final.counts, { received: 4, accepted: 1, rejected: 3, duplicate: 0 });
  assert.deepEqual(final.log.map(({ status }) => status), ["rejected", "rejected", "rejected", "accepted"]);
  assert.ok(final.log.every(({ ttnDeviceId }) => ttnDeviceId === "lilygo-teste"));
  assert.doesNotMatch(JSON.stringify(diagnostics), /test-key|frm_payload|AQ==/);
  subscriber.stop();
  assert.equal(client.ended, true);
});

test("o log atualiza a receção no lugar e mantém os totais mesmo após a expiração de linhas", async () => {
  const client = new EventEmitter();
  client.end = () => {};
  const first = Promise.withResolvers();
  const pending = Promise.withResolvers();
  let diagnostics;
  const subscriber = startTtnMqtt({
    env, connect: () => client,
    ingest: (envelope) => {
      if (envelope.uplink_message.frm_payload === "first") return first.promise;
      if (envelope.uplink_message.frm_payload === "pending") return pending.promise;
      return { duplicate: true };
    },
    onDiagnostics: (state) => { diagnostics = state; },
  });
  const topic = "v3/grupo4-pratica2@ttn/devices/lilygo-teste/up";
  function send(payload, fPort = 3) {
    const body = {
      end_device_ids: {
        application_ids: { application_id: "grupo4-pratica2" },
        device_id: "lilygo-teste", dev_eui: "0102030405060708",
      },
      uplink_message: { f_port: fPort, frm_payload: payload },
    };
    client.emit("message", topic, Buffer.from(JSON.stringify(body)));
  }
  try {
    send("first");
    const initial = diagnostics.log[0];
    assert.equal(initial.status, "processing");
    assert.equal(initial.event_type, null);
    assert.equal(initial.event_id, null);
    send("duplicate");
    first.resolve({ duplicate: false, event_type: "manual_sos", event_id: 101 });
    await new Promise(setImmediate);
    assert.deepEqual(diagnostics.counts, { received: 2, accepted: 1, rejected: 0, duplicate: 1 });
    assert.deepEqual(diagnostics.log.map(({ status }) => status), ["duplicate", "accepted"]);
    assert.equal(diagnostics.log[1].sequence, initial.sequence);
    assert.equal(diagnostics.log[1].at, initial.at);
    assert.equal(diagnostics.log[1].event_type, "manual_sos");
    assert.equal(diagnostics.log[1].event_id, 101);
    assert.equal(initial.status, "processing");

    send("pending");
    const lastPending = diagnostics.log[0].sequence;
    for (let i = 0; i < diagnostics.logLimit; i++) send("invalid-port", 2);
    assert.equal(diagnostics.logLimit, 200);
    assert.equal(diagnostics.log.length, 200);
    assert.ok(diagnostics.log.every((entry) => entry.sequence > lastPending));
    pending.resolve({ duplicate: false });
    await new Promise(setImmediate);
    assert.deepEqual(diagnostics.counts, { received: 203, accepted: 2, rejected: 200, duplicate: 1 });
    assert.equal(diagnostics.lastAccepted.sequence, lastPending);
    assert.equal(diagnostics.lastUplink.status, "rejected");
    assert.ok(diagnostics.log.every((entry) => entry.sequence > lastPending));
    assert.doesNotMatch(JSON.stringify(diagnostics), /invalid-port|frm_payload/);
  } finally {
    subscriber.stop();
  }
});

test("MQTT fica desligado por omissão e rejeita configuração insegura", () => {
  let connected = false;
  const connect = () => { connected = true; };
  const diagnostics = [];
  startTtnMqtt({ env: {}, connect, onDiagnostics: (state) => diagnostics.push(state) }).stop();
  assert.equal(diagnostics[0].connection, "disabled");
  assert.equal(connected, false);
  assert.throws(() => startTtnMqtt({ env: { ...env, TTN_MQTT_URL: "mqtt://localhost:1883" }, connect }), /mqtts:\/\//);
  assert.equal(connected, false);
});

test("o diagnóstico distingue subscrição recusada, perda de ligação e reconexão", () => {
  const client = new EventEmitter();
  const callbacks = [];
  client.subscribe = (_topic, _options, callback) => callbacks.push(callback);
  client.end = () => {};
  const diagnostics = [];
  const subscriber = startTtnMqtt({
    env, connect: () => client, onDiagnostics: (state) => diagnostics.push(state),
    logger: { log: () => {}, error: () => {} },
  });
  client.emit("connect");
  assert.equal(diagnostics.at(-1).connection, "subscribing");
  callbacks.shift()(null, [{ qos: 128 }]);
  assert.equal(diagnostics.at(-1).connection, "subscription-failed");
  assert.equal(diagnostics.at(-1).issue, "subscription");
  client.emit("close");
  assert.equal(diagnostics.at(-1).connection, "disconnected");
  client.emit("reconnect");
  assert.equal(diagnostics.at(-1).connection, "reconnecting");
  client.emit("error", Object.assign(new Error("segredo do broker"), { code: "ENOTFOUND" }));
  assert.equal(diagnostics.at(-1).issue, "dns");
  assert.doesNotMatch(JSON.stringify(diagnostics), /segredo/);
  client.emit("connect");
  const late = callbacks.shift();
  client.emit("close");
  late(null, [{ qos: 0 }]);
  assert.equal(diagnostics.at(-1).connection, "disconnected");
  client.emit("connect");
  callbacks.shift()(null, [{ qos: 0 }]);
  assert.equal(diagnostics.at(-1).connection, "subscribed");
  assert.equal(diagnostics.at(-1).issue, null);
  subscriber.stop();
});
