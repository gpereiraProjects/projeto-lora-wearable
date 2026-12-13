import test from "node:test";
import assert from "node:assert/strict";
import { httpConfig, storageConfig, associationConfig, runtimeFlags, droneConfig,
  telloConfig, telloVideoConfig, ttnMqttConfig, ttnDownlinkConfig, gpsHttpsConfig,
  gpsConfig, prepareDemoEnvironment, validateLauncherEnvironment } from "../config.js";

test("safe development defaults and explicit demo override retain configured flight choices", () => {
  assert.equal(storageConfig({}).storage, "postgres");
  assert.equal(httpConfig({}).host, "127.0.0.1");
  assert.equal(httpConfig({}).port, 3001);
  assert.equal(httpConfig({}).cookieSecure, false);
  assert.equal(associationConfig({}).radiusM, 50);
  assert.equal(runtimeFlags({}).droneExecutionEnabled, false);
  assert.equal(telloConfig({}).flightEnabled, false);
  assert.equal(telloVideoConfig({}).enabled, false);
  const env = { STORAGE: "postgres", TELLO_FLIGHT_ENABLED: "true" };
  prepareDemoEnvironment(env);
  assert.equal(env.STORAGE, "memory");
  assert.equal(env.TELLO_FLIGHT_ENABLED, "true");
  assert.equal(env.DRONE_EXECUTION_ENABLED, "false");
});

test("configuration is read at call time and scopes do not require unrelated credentials", () => {
  const env = { PORT: "3100", WEB_ORIGINS: "https://one.invalid,https://two.invalid", COOKIE_SECURE: "true" };
  assert.equal(httpConfig(env).port, 3100);
  assert.deepEqual(httpConfig(env).origins, ["https://one.invalid", "https://two.invalid"]);
  assert.equal(httpConfig(env).cookieSecure, true);
  env.PORT = "3200";
  assert.equal(httpConfig(env).port, 3200);
  assert.equal(ttnMqttConfig({}).enabled, false);
  assert.equal(gpsConfig({}).tokenHash, undefined);
});

test("development placeholders and Compose password overrides retain explicit database precedence", () => {
  assert.equal(storageConfig({}).demoPassword, "CHANGE_ME_DEV_ONLY");
  assert.equal(storageConfig({ DEMO_PASSWORD: "fixture-only" }).demoPassword, "fixture-only");
  const generated = new URL(storageConfig({ POSTGRES_PASSWORD: "fixture /@" }).databaseUrl);
  assert.equal(decodeURIComponent(generated.password), "fixture /@");
  assert.equal(storageConfig({ POSTGRES_PASSWORD: "fixture /@" }).postgresTestUrl, generated.href);
  const explicit = "postgres://fixture:fixture@localhost/fixture";
  assert.equal(storageConfig({ DATABASE_URL: explicit, POSTGRES_PASSWORD: "unused" }).databaseUrl, explicit);
});

test("invalid safety flags, ports, storage and radius fail with variable names only", () => {
  const sentinel = "test-secret-never-echo";
  for (const [read, env, name] of [
    [runtimeFlags, { TELLO_FLIGHT_ENABLED: sentinel }, "TELLO_FLIGHT_ENABLED"],
    [runtimeFlags, { DRONE_EXECUTION_ENABLED: sentinel }, "DRONE_EXECUTION_ENABLED"],
    [httpConfig, { PORT: sentinel }, "PORT"],
    [storageConfig, { STORAGE: sentinel }, "STORAGE"],
    [associationConfig, { WEARABLE_ASSOCIATION_RADIUS_M: sentinel }, "WEARABLE_ASSOCIATION_RADIUS_M"],
    [telloConfig, { TELLO_LOCAL_PORT: "0" }, "TELLO_LOCAL_PORT"],
    [telloVideoConfig, { TELLO_VIDEO_PORT: "65536" }, "TELLO_VIDEO_PORT"],
  ]) assert.throws(() => read(env), error => error.message.includes(name) && !error.message.includes(sentinel));
});

test("SITL config still rejects remote endpoints and invalid MAVLink identities", () => {
  assert.equal(droneConfig({}).endpoint, "tcp://127.0.0.1:5760");
  assert.throws(() => droneConfig({ DRONE_ENDPOINT: "tcp://192.0.2.1:5760" }), /SITL/);
  assert.throws(() => droneConfig({ DRONE_SYSTEM_ID: "256" }), /DRONE_SYSTEM_ID/);
  assert.throws(() => validateLauncherEnvironment({ HOST: "0.0.0.0" }));
  assert.throws(() => validateLauncherEnvironment({ DOTENV_CONFIG_OVERRIDE: "true" }));
});

test("TTN requires TLS MQTT and separate credentials for downlink without leaking URLs", () => {
  const env = { TTN_MQTT_ENABLED: "true", TTN_APPLICATION_ID: "test-app", TTN_MQTT_API_KEY: "test-key", TTN_MQTT_URL: "mqtts://example.invalid:8883" };
  assert.equal(ttnMqttConfig(env).enabled, true);
  assert.throws(() => ttnDownlinkConfig(env), /TTN_API_KEY/);
  for (const url of ["mqtt://example.invalid", "mqtts://user:test-secret@example.invalid", "bad-test-secret"])
    assert.throws(() => ttnMqttConfig({ ...env, TTN_MQTT_URL: url }), error => !error.message.includes("test-secret"));
});

test("GPS HTTPS requires specific IPv4, valid digest and bounded port", () => {
  const env = { TT_HTTPS_HOST: "192.0.2.1", DRONE_TT_TOKEN_SHA256: "1".repeat(64) };
  assert.equal(gpsHttpsConfig(env).port, 3443);
  assert.throws(() => gpsHttpsConfig({ ...env, TT_HTTPS_HOST: "0.0.0.0" }));
  assert.throws(() => gpsHttpsConfig({ ...env, DRONE_TT_TOKEN_SHA256: "invalid" }));
  assert.throws(() => gpsHttpsConfig({ ...env, TT_HTTPS_PORT: "65536" }));
});

test("Tello environment validation retains direct/router safeguards and supervision defaults", () => {
  assert.equal(telloConfig({}).keepaliveCommand, "keepalive");
  assert.equal(telloConfig({ TELLO_ROUTER_MODE: "true" }).keepaliveCommand, "command");
  assert.equal(telloConfig({ TELLO_ENABLED: "true", TELLO_BIND: "192.0.2.2" }).flightEnabled, false);
  assert.throws(() => telloConfig({ TELLO_ENABLED: "true" }), /TELLO_BIND/);
  assert.throws(() => telloConfig({ TELLO_ENABLED: "true", TELLO_ROUTER_MODE: "true" }), /Tello/);
  assert.throws(() => telloConfig({ TELLO_LOCAL_PORT: "8890" }), /TELLO_LOCAL_PORT/);
  assert.throws(() => telloConfig({ TELLO_KEEPALIVE_COMMAND: "invalid" }), /TELLO_KEEPALIVE_COMMAND/);
});
