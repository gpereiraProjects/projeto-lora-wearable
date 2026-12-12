import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { WebSocket } from "ws";
import { DroneGps, MemoryGpsRepository, gpsInputSchema } from "./droneGps.js";
import { Engine } from "../domain/engine.js";
import { Auth } from "../http/auth.js";
import { createApplication } from "../http/app.js";

const token = "test-only-device-token-long-enough";
const tokenHash = createHash("sha256").update(token).digest("hex");
const sample = (extra = {}) => ({ deviceId: "drone-tt-01", bootId: randomUUID(), sequence: 1,
  fix: true, latitude: 40.65, longitude: -7.91, altitude: 485, speed: 0.2,
  satellites: 9, hdop: 1.1, fixAgeMs: 100, timestamp: null, ...extra });

test("GPS validates fix, nulls, ranges, units, strict shape and GNSS time", async () => {
  for (const invalid of [ { latitude: 91 }, { longitude: -181 }, { speed: -1 }, { speed: Infinity },
    { latitude: "40" }, { hdop: -1 }, { satellites: 1.5 }, { fixAgeMs: 5001 },
    { timestamp: "wrong" }, { flightState: "flying" }, { fix: false }, { sequence: -1 } ])
    assert.equal(gpsInputSchema.safeParse(sample(invalid)).success, false, JSON.stringify(invalid));
  assert.equal(gpsInputSchema.safeParse(sample({ latitude: 0, longitude: 0 })).success, true);
  const gps = new DroneGps();
  await assert.rejects(gps.ingest(sample({ timestamp: "2020-01-01T00:00:00Z" })), { status: 422 });
});

test("GPS exact retries do not refresh lastSeen; order, reboot replay and rate limits", async () => {
  const repo = new MemoryGpsRepository(), gps = new DroneGps(repo, tokenHash);
  const s = sample(), now = Date.now();
  await gps.ingest(s, now);
  assert.equal((await gps.ingest(s, now + 11000)).duplicate, true);
  assert.equal(gps.snapshot(now + 11000)[0].state, "offline");
  assert.equal(gps.snapshot(now + 9999)[0].state, "online");
  assert.equal(gps.snapshot(now + 10000)[0].state, "offline");
  assert.equal(gps.snapshot(now - 1000)[0].state, "offline");
  await assert.rejects(gps.ingest({ ...s, altitude: 490 }, now + 12000), { status: 409 });
  await assert.rejects(gps.ingest({ ...s, sequence: 0 }, now + 12000), { status: 409 });
  await assert.rejects(gps.ingest({ ...s, sequence: 2 }, now + 100), { status: 429 });
  await gps.ingest({ ...s, sequence: 2 }, now + 2000);
  const reboot = sample({ sequence: 0 });
  await gps.ingest(reboot, now + 4000);
  await assert.rejects(gps.ingest({ ...s, sequence: 3 }, now + 6000), { status: 409 });
  // Service restart uses durable repository high water marks.
  const restarted = new DroneGps(repo, tokenHash); await restarted.init();
  assert.equal((await restarted.ingest(reboot, now + 20000)).duplicate, true);
  assert.equal(restarted.snapshot(now + 20000)[0].state, "offline");
});

test("GPS no-fix heartbeat keeps module online and preserves an explicitly stale last position", async () => {
  const gps = new DroneGps(), now = Date.now(), s = sample();
  await gps.ingest(s, now);
  await gps.ingest({ ...s, sequence: 2, fix: false, latitude: null, longitude: null,
    altitude: null, speed: null, hdop: null, fixAgeMs: null }, now + 2000);
  const d = gps.snapshot(now + 2000)[0];
  assert.equal(d.state, "online"); assert.equal(d.gpsFresh, false);
  assert.equal(d.lastPosition.latitude, s.latitude); assert.equal(d.flightState, "unknown");
  assert.equal(d.latest.latitude, null);
});

test("GPS repository failure never exposes an uncommitted online position", async () => {
  const gps = new DroneGps({ ingest: async () => { throw new Error("database unavailable"); } });
  await assert.rejects(gps.ingest(sample()));
  assert.equal(gps.snapshot()[0].lastSeen, null);
});

test("GPS API authenticates devices, protects reads and broadcasts only to operator", async t => {
  const engine = new Engine(); engine.seed();
  const auth = new Auth(engine.technicians, "test-password");
  const gps = new DroneGps(new MemoryGpsRepository(), tokenHash); await gps.init();
  const runtime = createApplication(engine, { save: async () => {} }, auth, undefined, undefined, gps);
  await new Promise(resolve => runtime.server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${runtime.server.address().port}`;
  const sockets = [];
  t.after(async () => {
    sockets.forEach(s => s.terminate()); runtime.closeExecution(); runtime.closeSockets();
    await runtime.drain(); await new Promise(resolve => runtime.server.close(resolve));
  });
  const login = email => "guardian_session=" + auth.login(email, "test-password").token;
  const operator = login("operador@guardian.local"), technician = login("tecnico1@guardian.local");
  const send = (s, authorization = `Bearer ${token}`) => fetch(base + "/api/ingest/drones/drone-tt-01/gps", {
    method: "POST", headers: { "Content-Type": "application/json", authorization }, body: JSON.stringify(s),
  });
  assert.equal((await send(sample(), "Bearer wrong")).status, 401);
  assert.equal((await send(sample(), operator)).status, 401);
  assert.equal((await send(sample({ latitude: 95 }))).status, 422);
  assert.equal((await fetch(base + "/api/gps-drones")).status, 401);
  assert.equal((await fetch(base + "/api/gps-drones", { headers: { cookie: technician } })).status, 403);
  const open = async cookie => {
    const ws = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { cookie } }); sockets.push(ws);
    const [raw] = await once(ws, "message"); return { ws, state: JSON.parse(raw).data };
  };
  const op = await open(operator), tech = await open(technician);
  assert.equal(op.state.gpsDrones.length, 1); assert.deepEqual(tech.state.gpsDrones, []);
  const opMessage = once(op.ws, "message"), techMessage = once(tech.ws, "message");
  const s = sample(); const response = await send(s);
  assert.equal(response.status, 202);
  const [opRaw] = await opMessage, [techRaw] = await techMessage;
  assert.equal(JSON.parse(opRaw).data.gpsDrones[0].latest.latitude, s.latitude);
  assert.deepEqual(JSON.parse(techRaw).data.gpsDrones, []);
  assert.equal((await send(s)).status, 200);
  const state = await (await fetch(base + "/api/gps-drones", { headers: { cookie: operator } })).json();
  assert.equal(state[0].flightState, "unknown");
  assert.notEqual(state[0].lastSeen, s.timestamp);
  // Verify the scheduler broadcasts offline without relying on an arriving packet or engine.tick.
  await new Promise(resolve => setTimeout(resolve, 1100));
  const offlineMessage = once(op.ws, "message");
  gps.drone.lastSeen = new Date(Date.now() - 11000).toISOString();
  const [offlineRaw] = await offlineMessage;
  assert.equal(JSON.parse(offlineRaw).data.gpsDrones[0].state, "offline");
});
