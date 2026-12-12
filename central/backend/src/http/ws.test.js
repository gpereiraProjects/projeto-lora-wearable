import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket } from "ws";
import { createRealtime } from "./ws.js";

async function fixture(t) {
  const server = createServer();
  const sessions = new Map([
    ["operator", { id: "O", role: "operator" }],
    ["technician", { id: "T", role: "technician" }],
  ]);
  const auth = { resolve: cookie => sessions.get(cookie), revokedIds: new Set() };
  const realtime = createRealtime({ server, auth, origins: ["http://allowed.invalid"],
    snapshotForUser: user => ({ role: user.role }), getDiagnostics: () => ({ connection: "subscribed" }) });
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.terminate();
    realtime.close();
    await new Promise(resolve => server.close(resolve));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  function connect(cookie, origin = "http://allowed.invalid", path = "/ws") {
    const client = new WebSocket(`ws://127.0.0.1:${server.address().port}${path}`, { headers: { Cookie: cookie, Origin: origin } });
    clients.push(client);
    return client;
  }
  return { realtime, connect, auth, sessions };
}
const message = client => once(client, "message").then(([data]) => JSON.parse(data.toString()));

test("WebSocket preserves initial snapshots, operator-only diagnostics and revocation close codes", { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const operator = f.connect("operator"), technician = f.connect("technician");
  const opInitial = message(operator), techInitial = message(technician);
  assert.deepEqual(await opInitial, { type: "snapshot", data: { role: "operator" } });
  assert.deepEqual(await techInitial, { type: "snapshot", data: { role: "technician" } });
  const techTypes = [];
  technician.on("message", data => techTypes.push(JSON.parse(data).type));
  const diagnostic = message(operator);
  f.realtime.publish("ttn-diagnostics");
  assert.deepEqual(await diagnostic, { type: "ttn-diagnostics", data: { connection: "subscribed" } });
  const snapshot = message(technician);
  f.realtime.publish();
  await snapshot;
  assert.deepEqual(techTypes, ["snapshot"]);
  const closed = once(technician, "close");
  f.sessions.delete("technician"); f.auth.revokedIds.add("T");
  f.realtime.publish();
  assert.equal((await closed)[0], 4001);
  const expired = once(operator, "close");
  f.sessions.delete("operator"); f.realtime.publish();
  assert.equal((await expired)[0], 1008);
});

test("WebSocket rejects missing session, unapproved origin and nonexact path with HTTP 401", { timeout: 5000 }, async t => {
  const f = await fixture(t);
  for (const [cookie, origin, path] of [
    ["unknown", "http://allowed.invalid", "/ws"],
    ["operator", "http://blocked.invalid", "/ws"],
    ["operator", "http://allowed.invalid", "/ws?extra=1"],
  ]) {
    const client = f.connect(cookie, origin, path);
    const error = await new Promise(resolve => client.once("error", resolve));
    assert.match(error.message, /401/);
  }
});
