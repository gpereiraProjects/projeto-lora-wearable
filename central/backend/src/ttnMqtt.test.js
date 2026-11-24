import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { startTtnMqtt } from "./ttnMqtt.js";

const env = {
  TTN_MQTT_ENABLED: "true",
  TTN_MQTT_URL: "mqtts://eu1.cloud.thethings.network:8883",
  TTN_APPLICATION_ID: "grupo4-pratica2",
  TTN_MQTT_API_KEY: "test-key",
};

test("MQTT subscreve os uplinks e encaminha apenas FPort 3 da aplicação", async () => {
  const client = new EventEmitter();
  const subscriptions = [];
  const ingested = [];
  client.subscribe = (topic, options, callback) => {
    subscriptions.push({ topic, options });
    callback(null);
  };
  client.end = () => { client.ended = true; };
  const logs = [];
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
    logger: { log: () => {}, error: (...args) => logs.push(args) },
  });
  client.emit("connect");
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
  subscriber.stop();
  assert.equal(client.ended, true);
});

test("MQTT fica desligado por omissão e rejeita configuração insegura", () => {
  let connected = false;
  const connect = () => { connected = true; };
  startTtnMqtt({ env: {}, connect }).stop();
  assert.equal(connected, false);
  assert.throws(() => startTtnMqtt({ env: { ...env, TTN_MQTT_URL: "mqtt://localhost:1883" }, connect }), /mqtts:\/\//);
  assert.equal(connected, false);
});
