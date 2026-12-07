import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { TelloGateway, parseTelloState } from "./telloGateway.js";

// In-process UDP transport: no physical network or flight command can be reached.
function fixture(t, options = {}) {
  let now = 10000, active = 0, peak = 0, interfacesPresent = true;
  const sockets = [], commands = [], replies = [];
  class Socket extends EventEmitter {
    bind(port, address, callback) {
      this.port = port; this.address = address;
      queueMicrotask(() => { if (!this.closed) callback?.(); });
    }
    send(command, port, address, callback) {
      commands.push(command); active++; peak = Math.max(peak, active);
      const answer = replies.shift();
      queueMicrotask(() => {
        active--; callback?.();
        if (answer === "socket-error") this.emit("error", Object.assign(new Error("unreachable"), { code: "ENETUNREACH" }));
        else if (answer !== "timeout") this.emit("message", Buffer.from(answer ?? (command === "battery?" ? "77" : "ok")), { address, port });
      });
    }
    close(callback) { this.closed = true; queueMicrotask(() => { this.emit("close"); callback?.(); }); }
  }
  const gateway = new TelloGateway({ enabled: true, localAddress: "192.168.10.2", timeoutMs: 20,
    clock: () => now, interfaces: () => interfacesPresent ? { wifi: [{ family: "IPv4", address: "192.168.10.2" }] } : {},
    socketFactory: () => { const socket = new Socket(); sockets.push(socket); return socket; }, ...options });
  t.after(() => gateway.stop());
  return { gateway, sockets, commands, replies, advance: ms => { now += ms; }, removeInterface: () => { interfacesPresent = false; },
    peak: () => peak, state: (text, address = "192.168.10.1") => sockets.find(s => s.port === 8890 && !s.closed)?.emit("message", Buffer.from(text), { address, port: 8890 }) };
}

test("disabled gateway is explicit and allocates no sockets; physical commands default to blocked", async t => {
  const f = fixture(t, { enabled: false });
  const s = await f.gateway.probe();
  assert.equal(s.enabled, false); assert.equal(s.connected, false); assert.match(s.disabledReason, /desativado/);
  assert.equal(f.sockets.length, 0);
  await assert.rejects(f.gateway.command("takeoff", "COMANDAR TELLO takeoff"), /desativados/);
  assert.deepEqual(f.commands, []);
});

test("whole probes and commands share one queue, including their two SDK requests", async t => {
  const f = fixture(t, { flightEnabled: true });
  await f.gateway.probe();
  await Promise.all([f.gateway.probe(), f.gateway.command("stop", "COMANDAR TELLO stop"), f.gateway.probe()]);
  assert.equal(f.peak(), 1);
  assert.deepEqual(f.commands, ["command", "battery?", "command", "battery?", "stop", "command", "battery?"]);
  const commandSockets = f.sockets.filter(s => s.port === 0);
  assert.ok(commandSockets.every(s => s.closed && s.listenerCount("error") > 0));
  assert.ok(f.sockets.every(s => s.port !== 11111));
});

test("video start and stop share the serialized gateway queue without enabling flight controls", async t => {
  const f = fixture(t);
  await f.gateway.probe();
  const lifecycle = [];
  const video = { enabled: true, running: false,
    async start() { lifecycle.push("receiver-start"); this.running = true; return this.snapshot(); },
    async stop() { lifecycle.push("receiver-stop"); this.running = false; return this.snapshot(); },
    snapshot() { return { enabled: true, running: this.running }; } };
  await f.gateway.startVideo(video);
  assert.equal(f.gateway.snapshot().flightEnabled, false);
  assert.deepEqual(f.commands, ["command", "battery?", "streamon"]);
  await f.gateway.stopVideo(video);
  assert.deepEqual(f.commands, ["command", "battery?", "streamon", "streamoff"]);
  assert.deepEqual(lifecycle, ["receiver-start", "receiver-stop"]);
  assert.equal(video.running, false);
});

test("router discovery uses the authenticated bridge envelope and records the TT reply address", async t => {
  const commands = [];
  class RouterSocket extends EventEmitter {
    setBroadcast() {}
    bind(_port, _address, callback) { queueMicrotask(() => callback()); }
    send(packet, port, address, callback) {
      commands.push(packet);
      callback?.();
      if (address.endsWith(".255") || address === "255.255.255.255")
        queueMicrotask(() => this.emit("message", Buffer.from("ok"), { address: "192.168.10.51", port }));
      else queueMicrotask(() => this.emit("message", Buffer.from(packet.endsWith("battery?") ? "72" : "ok"), { address, port }));
    }
    close(callback) { queueMicrotask(() => { this.emit("close"); callback?.(); }); }
  }
  const gateway = new TelloGateway({ enabled: true, routerMode: true, relayToken: "a-secure-bridge-token", timeoutMs: 20,
    interfaces: () => ({ wifi: [{ family: "IPv4", address: "192.168.10.2", internal: false }] }), socketFactory: () => new RouterSocket() });
  t.after(() => gateway.stop());
  const found = await gateway.discover();
  assert.equal(found.host, "192.168.10.51");
  assert.ok(commands.length >= 1);
  assert.ok(commands.every(command => command === "a-secure-bridge-token|command"));
  const discoveryCount = commands.length;
  await gateway.probe();
  assert.deepEqual(commands.slice(discoveryCount), ["a-secure-bridge-token|command", "a-secure-bridge-token|battery?"]);
});

test("enabled gateway still blocks physical commands by default and motion never refreshes battery age", async t => {
  const f = fixture(t);
  const status = await f.gateway.probe();
  assert.equal(status.flightEnabled, false);
  await assert.rejects(f.gateway.command("takeoff", "COMANDAR TELLO takeoff"), /desativados/);
  assert.deepEqual(f.commands, ["command", "battery?"]);
  const simulated = fixture(t, { flightEnabled: true });
  await simulated.gateway.probe();
  simulated.advance(2000);
  await simulated.gateway.command("stop", "COMANDAR TELLO stop");
  assert.equal(simulated.gateway.snapshot().batteryUpdatedAt, 10000);
  assert.equal(simulated.gateway.snapshot().lastSeen, 12000);
});

test("asynchronous socket errors after bind invalidate connection without crashing; queue recovers", async t => {
  const f = fixture(t);
  await f.gateway.probe();
  f.replies.push("socket-error");
  const s = await f.gateway.probe();
  assert.equal(s.connected, false); assert.match(s.lastError, /ENETUNREACH/);
  assert.equal((await f.gateway.probe()).connected, true);
  f.sockets.find(s => s.port === 8890 && !s.closed).emit("error", Object.assign(new Error("bind lost"), { code: "EADDRNOTAVAIL" }));
  assert.equal(f.gateway.snapshot().connected, false);
  assert.equal(f.gateway.snapshot().stateListening, false);
  assert.match(f.gateway.snapshot().lastError, /8890.*EADDRNOTAVAIL/);
  assert.equal((await f.gateway.probe()).connected, true);
});

test("bind error before listening is caught and closes receiver", async t => {
  class BrokenSocket extends EventEmitter {
    bind() { queueMicrotask(() => this.emit("error", Object.assign(new Error("busy"), { code: "EADDRINUSE" }))); }
    close(cb) { queueMicrotask(() => { this.emit("close"); cb?.(); }); }
  }
  const f = fixture(t, { socketFactory: () => new BrokenSocket() });
  await assert.rejects(f.gateway.start(), /EADDRINUSE/);
  assert.equal(f.gateway.snapshot().connected, false);
  assert.equal(f.gateway.snapshot().stateListening, false);
});

test("state parsing validates values, sender, size, own battery timestamp and expiry", async t => {
  const f = fixture(t);
  await f.gateway.start();
  f.state("bat:75;h:120;tof:130;time:9;templ:30;temph:32;pitch:0;vgx:1;baro:123.45;");
  let s = f.gateway.snapshot();
  assert.equal(s.connected, false); // UDP telemetry is not an SDK handshake.
  assert.equal(s.statePackets, 1); assert.equal(s.telemetry.h, 120); assert.equal(s.batteryPercent, 75);
  assert.equal(s.batteryUpdatedAt, 10000); assert.equal(s.stateFresh, true);
  f.state("bat:12;", "192.168.10.99"); f.state("bat:101;"); f.state("bat:NaN;");
  f.state("bat:10;h:Infinity;"); f.state("bat:10;bat:11;"); f.state("x".repeat(4097));
  assert.equal(f.gateway.snapshot().statePackets, 1);
  await f.gateway.probe();
  f.advance(4000); f.state("bat:70;h:0;");
  assert.equal(f.gateway.snapshot().connected, true);
  assert.equal(f.gateway.snapshot().batteryUpdatedAt, 14000);
  f.advance(5001); s = f.gateway.snapshot();
  assert.equal(s.stateFresh, false); assert.equal(s.batteryFresh, false); assert.equal(s.connected, false);
  assert.equal(s.telemetry.bat, 70); assert.equal(s.flightState, "unknown");
  await f.gateway.stop(); assert.equal(f.gateway.snapshot().stateListening, false);
});

test("TELLO_BIND must belong to an active IPv4 interface at startup and each probe", async t => {
  assert.throws(() => new TelloGateway({ enabled: true, localAddress: "0.0.0.0" }), /TELLO_BIND/);
  const f = fixture(t);
  await f.gateway.probe(); f.removeInterface();
  const s = await f.gateway.probe();
  assert.equal(s.connected, false); assert.match(s.lastError, /interface IPv4 ativa/);
  assert.equal(f.commands.length, 2);
  await assert.rejects(f.gateway.start(), /interface IPv4 ativa/);
});

test("timeouts and unexpected responses immediately invalidate status; commands need recent handshake", async t => {
  const f = fixture(t, { flightEnabled: true });
  await assert.rejects(f.gateway.command("stop", "COMANDAR TELLO stop"), /Handshake/);
  assert.deepEqual(f.commands, []);
  await f.gateway.probe(); f.replies.push("timeout");
  await assert.rejects(f.gateway.command("stop", "COMANDAR TELLO stop"), /Timeout UDP/);
  assert.equal(f.gateway.snapshot().connected, false); assert.match(f.gateway.snapshot().lastError, /Timeout UDP/);
  f.state("bat:40;h:0;"); assert.equal(f.gateway.snapshot().connected, false);
  f.replies.push("error"); assert.match((await f.gateway.probe()).lastError, /Resposta inesperada/);
  f.replies.push("ok", "999"); assert.match((await f.gateway.probe()).lastError, /bateria inválida/);
  assert.equal((await f.gateway.probe()).connected, true);
});

test("shutdown cancels pending UDP and refuses queued work without binding video", async t => {
  const f = fixture(t);
  f.replies.push("timeout");
  const probe = f.gateway.probe();
  while (!f.commands.length) await new Promise(resolve => setImmediate(resolve));
  const pending = f.gateway.probe();
  await f.gateway.stop();
  assert.equal((await probe).connected, false); assert.equal((await pending).connected, false);
  assert.ok(f.sockets.every(s => s.closed));
  assert.equal(f.commands.length, 1);
});

test("parser ignores extension keys but never accepts missing or malformed battery", () => {
  assert.deepEqual(parseTelloState(Buffer.from("bat:99;temp:40;mid:-1;mpry:0,0,0;\r\n")), { bat: 99, temp: 40 });
  for (const text of ["", "h:10;", "bat:;", "bat:1.5;", "bat:30:bad;", "bat:50;temp:999;"])
    assert.equal(parseTelloState(Buffer.from(text)), null);
});
