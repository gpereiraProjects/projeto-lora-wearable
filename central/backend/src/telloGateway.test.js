import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { TelloGateway, parseTelloState, mountTelloRoutes } from "./telloGateway.js";

// In-process UDP transport: no physical network or flight command can be reached.
function fixture(t, options = {}) {
  let now = 10000, active = 0, peak = 0, interfacesPresent = true;
  const sockets = [], commands = [], replies = [];
  let replyPort = null;
  class Socket extends EventEmitter {
    bind(port, address, callback) {
      this.port = port; this.address = address;
      queueMicrotask(() => { if (!this.closed) callback?.(); });
    }
    send(command, port, address, callback) {
      commands.push(command); active++; peak = Math.max(peak, active);
      replyPort ??= this.port;
      const answer = replies.shift();
      queueMicrotask(() => {
        active--; callback?.();
        if (answer === "socket-error") this.emit("error", Object.assign(new Error("unreachable"), { code: "ENETUNREACH" }));
        else if (answer !== "timeout") sockets.find(s => s.port === replyPort && !s.closed)?.emit("message", Buffer.from(answer ?? (command === "battery?" ? "77" : "ok")), { address, port });
      });
    }
    close(callback) { this.closed = true; queueMicrotask(() => { this.emit("close"); callback?.(); }); }
  }
  const gateway = new TelloGateway({ enabled: true, localAddress: "192.168.10.2", timeoutMs: 20,
    timeouts: { diagnostic: 20, movement: 20, stop: 20, takeoff: 20, land: 20 },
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
  assert.deepEqual(f.commands, ["command", "battery?", "stop", "command", "battery?", "command", "battery?"]);
  const commandSockets = f.sockets.filter(s => s.port === 9000);
  assert.equal(commandSockets.length, 1);
  assert.ok(commandSockets.every(s => s.listenerCount("error") > 0));
  assert.ok(f.sockets.every(s => s.port !== 11111));
  await f.gateway.stop(); assert.ok(commandSockets.every(s => s.closed));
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
  f.advance(30000);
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
  assert.equal(s.stateFresh, false); assert.equal(s.batteryFresh, false);
  f.advance(10000); assert.equal(f.gateway.snapshot().connected, false);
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
  await assert.rejects(f.gateway.command("forward_20", "COMANDAR TELLO forward_20"), /Handshake/);
  assert.deepEqual(f.commands, []);
  await f.gateway.probe(); f.replies.push("timeout");
  await assert.rejects(f.gateway.command("stop", "COMANDAR TELLO stop"), /Timeout UDP/);
  assert.equal(f.gateway.snapshot().connected, false); assert.match(f.gateway.snapshot().lastError, /Timeout UDP/);
  f.state("bat:40;h:0;"); assert.equal(f.gateway.snapshot().connected, false);
  f.advance(30000);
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

const flush = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
function controlled(t, options = {}) {
  let now = 1000, nextTimer = 0;
  const timers = new Map(), sockets = [], packets = [], hold = new Set();
  const reply = (packet, text = "ok") => {
    packet.answered = true;
    packet.socket.emit("message", Buffer.from(text), { address: gateway.host, port: 8889 });
  };
  class Socket extends EventEmitter {
    bind(port, _address, cb) {
      this.port = port || Array.from({ length: 100 }, (_, i) => 40000 + i).find(p => !sockets.some(s => s !== this && s.port === p && !s.closed));
      queueMicrotask(() => { if (!this.closed) cb(); });
    }
    send(command, _port, _host, cb) {
      const packet = { socket: this, command, at: now, answered: false }; packets.push(packet);
      const sdkCommand = command.includes("|") ? command.slice(command.indexOf("|") + 1) : command;
      queueMicrotask(() => { cb?.(); if (!hold.has(command)) reply(packet, sdkCommand === "battery?" ? "77" : "ok"); });
    }
    close(cb) { this.closed = true; queueMicrotask(() => { this.emit("close"); cb?.(); }); }
  }
  const gateway = new TelloGateway({ enabled: true, flightEnabled: true, localAddress: "192.168.10.2", clock: () => now,
    interfaces: () => ({ wifi: [{ family: "IPv4", address: "192.168.10.2" }] }),
    socketFactory: () => { const socket = new Socket(); sockets.push(socket); return socket; },
    schedule: (fn, delay) => { const id = ++nextTimer; timers.set(id, { fn, at: now + delay }); return id; },
    cancel: id => timers.delete(id), ...options });
  t.after(() => gateway.stop());
  return { gateway, packets, hold, reply, sockets, jump: ms => { now += ms; },
    commands: () => packets.map(p => p.command),
    state(text) { sockets.find(s => s.port === 8890 && !s.closed).emit("message", Buffer.from(text), { address: "192.168.10.1", port: 8890 }); },
    async advance(ms) {
      const end = now + ms;
      for (let count = 0; count < 1000; count++) {
        const due = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        now = due[1].at; timers.delete(due[0]); due[1].fn(); await flush();
      }
      now = end; await flush();
    },
  };
}

test("server rejects takeoff/motion without SDK, stale battery, low battery, or exact confirmation", async t => {
  const f = controlled(t);
  for (const action of ["takeoff", "forward_20"])
    await assert.rejects(f.gateway.command(action, `COMANDAR TELLO ${action}`), /Handshake/);
  assert.deepEqual(f.commands(), []);
  await f.gateway.probe();
  await assert.rejects(f.gateway.command("takeoff", "sim"), /Confirmação/);
  await f.advance(5001); // SDK remains recent, battery has independently expired.
  assert.equal(f.gateway.snapshot().connected, true);
  for (const action of ["takeoff", "forward_20"])
    await assert.rejects(f.gateway.command(action, `COMANDAR TELLO ${action}`), /Bateria recente/);
  f.state("bat:19;h:0;time:0;tof:0;");
  for (const action of ["takeoff", "up_20"])
    await assert.rejects(f.gateway.command(action, `COMANDAR TELLO ${action}`), /20%/);
  f.state("bat:20;h:0;time:0;tof:0;");
  assert.equal((await f.gateway.command("takeoff", "COMANDAR TELLO takeoff")).lastCommand.state, "acked");
  assert.equal(f.gateway.snapshot().flightState, "unknown"); // ACK alone is not proof of flight.
});

test("recovery overtakes normal queue and cancels previously queued motion even with expired SDK/battery", async t => {
  const f = controlled(t);
  await f.gateway.probe(); await f.advance(16000);
  const normal = f.gateway.probe();
  const motion = f.gateway.command("forward_20", "COMANDAR TELLO forward_20");
  const rejected = assert.rejects(motion, /cancelado/);
  const stop = f.gateway.command("stop", "COMANDAR TELLO stop");
  const land = f.gateway.command("land", "COMANDAR TELLO land");
  await Promise.all([normal, rejected, stop, land]);
  assert.deepEqual(f.commands(), ["command", "battery?", "stop", "land", "command", "battery?"]);
});

test("priority recovery interrupts a physical ACK wait, retains uncertainty and rejects concurrent movements", async t => {
  const f = controlled(t); await f.gateway.probe(); f.hold.add("forward 20");
  const moving = f.gateway.command("forward_20", "COMANDAR TELLO forward_20");
  const interrupted = assert.rejects(moving, /recuperação prioritária/);
  await flush(); assert.equal(f.gateway.snapshot().lastCommand.state, "sent");
  await assert.rejects(f.gateway.command("up_20", "COMANDAR TELLO up_20"), /em curso/);
  await assert.rejects(f.gateway.command("land", "COMANDAR TELLO land"), /Recuperação land enviada.*não confirmado/);
  const recovered = f.gateway.snapshot();
  await interrupted;
  assert.equal(recovered.lastCommand.state, "uncertain"); assert.equal(recovered.lastCommand.action, "land");
  assert.equal(recovered.uncertain, true); assert.equal(recovered.connected, false);
  assert.equal(recovered.uncertainCommand.action, "forward_20");
  await assert.rejects(f.gateway.command("takeoff", "COMANDAR TELLO takeoff"), /Handshake/);
  assert.deepEqual(f.commands(), ["command", "battery?", "forward 20", "land"]);
});

test("physical timeout quarantines the fixed channel, drops late ACK and requires a fresh probe after 30 seconds", async t => {
  const f = controlled(t); await f.gateway.probe(); f.hold.add("forward 20");
  const moving = f.gateway.command("forward_20", "COMANDAR TELLO forward_20");
  const timedOut = assert.rejects(moving, /7000 ms/); await flush();
  const old = f.packets.at(-1);
  await f.advance(6999); assert.equal(f.gateway.snapshot().lastCommand.state, "sent");
  await f.advance(1); await timedOut;
  assert.equal(f.gateway.snapshot().lastCommand.state, "uncertain");
  assert.equal(f.gateway.snapshot().connected, false); assert.equal(old.socket.closed, undefined);
  const count = f.packets.length;
  assert.match((await f.gateway.probe()).lastError, /quarentena/);
  assert.equal(f.packets.length, count);
  f.reply(old); await flush();
  assert.equal(f.gateway.snapshot().uncertain, true);
  await f.advance(29999);
  assert.match((await f.gateway.probe()).lastError, /quarentena/);
  await f.advance(1);
  f.hold.add("command");
  const probing = f.gateway.probe(); await flush();
  const fresh = f.packets.at(-1);
  assert.equal(fresh.socket, old.socket);
  assert.equal(fresh.command, "command");
  f.reply(fresh); await probing;
  assert.equal(f.gateway.snapshot().uncertain, false);
  assert.equal(f.commands().filter(command => command === "forward 20").length, 1);
  await f.gateway.stop(); assert.ok(f.sockets.every(s => s.closed));
});

test("physical categories use distinct deadlines and never retry; rejection is distinct from uncertainty", async t => {
  for (const [action, wire, deadline] of [["stop", "stop", 3000], ["land", "land", 12000], ["takeoff", "takeoff", 12000]]) {
    const f = controlled(t); await f.gateway.probe(); f.hold.add(wire);
    const request = f.gateway.command(action, `COMANDAR TELLO ${action}`);
    const failure = assert.rejects(request, new RegExp(`${deadline} ms`)); await flush();
    await f.advance(deadline - 1); assert.equal(f.gateway.snapshot().lastCommand.state, "sent");
    await f.advance(1); await failure;
    assert.equal(f.gateway.snapshot().lastCommand.state, "uncertain");
    assert.equal(f.commands().filter(command => command === wire).length, 1);
  }
  const f = controlled(t); await f.gateway.probe(); f.hold.add("up 20");
  const moving = f.gateway.command("up_20", "COMANDAR TELLO up_20");
  const failure = assert.rejects(moving, /recusou/); await flush(); f.reply(f.packets.at(-1), "error"); await failure;
  assert.equal(f.gateway.snapshot().lastCommand.state, "rejected"); assert.equal(f.gateway.snapshot().uncertain, false);
});

test("ACK beyond deadline is uncertain even if the event loop has not fired its timer", async t => {
  const f = controlled(t); await f.gateway.probe(); f.hold.add("forward 20");
  const moving = f.gateway.command("forward_20", "COMANDAR TELLO forward_20");
  const failure = assert.rejects(moving, /tardia/); await flush();
  f.jump(7001); f.reply(f.packets.at(-1)); await failure;
  assert.equal(f.gateway.snapshot().lastCommand.state, "uncertain");
  assert.equal(f.gateway.snapshot().connected, false);
});

test("only authenticated operator activity supervises keepalive; inactivity suspends it automatically", async t => {
  const f = controlled(t); await f.gateway.probe();
  const handlers = new Map(), app = { get: (path, handler) => handlers.set(path, handler), post() {} };
  mountTelloRoutes(app, f.gateway, q => q.user);
  const status = handlers.get("/api/tello/status"), response = { status() { return this; }, json() {} };
  status({ user: { role: "technician" } }, response);
  assert.equal(f.gateway.snapshot().keepalive.active, false);
  status({ user: { role: "operator" } }, response);
  assert.equal(f.gateway.snapshot().keepalive.active, true);
  await f.advance(8000);
  assert.equal(f.commands().at(-1), "keepalive"); assert.equal(f.gateway.snapshot().keepalive.lastSentAt, 9000);
  status({ user: { role: "operator" } }, response); // polling renews the operator deadline.
  await f.advance(24999); assert.equal(f.gateway.snapshot().keepalive.active, true);
  await f.advance(1); assert.equal(f.gateway.snapshot().keepalive.active, false);
  assert.match(f.gateway.snapshot().keepalive.reason, /atividade recente/);
  const count = f.commands().length; await f.advance(30000); assert.equal(f.commands().length, count);
});

test("keepalive timeout invalidates SDK and cannot restart from polling or telemetry without a new handshake", async t => {
  const f = controlled(t); await f.gateway.probe(); f.gateway.noteOperatorActivity(); f.hold.add("keepalive");
  await f.advance(8000); await f.advance(2500);
  assert.equal(f.gateway.snapshot().connected, false); assert.match(f.gateway.snapshot().lastError, /keepalive/);
  assert.equal(f.gateway.snapshot().keepalive.active, false);
  f.gateway.noteOperatorActivity(); f.state("bat:70;h:0;time:0;tof:0;");
  await f.advance(10000); assert.equal(f.commands().filter(command => command === "keepalive").length, 1);
  await f.advance(20000); f.gateway.noteOperatorActivity();
  await f.gateway.probe(); assert.equal(f.gateway.snapshot().keepalive.active, true);
});

test("fixed direct UDP port works with peers that retain their first response destination; command supervision is selectable", async t => {
  const f = controlled(t, { localCommandPort: 53005, keepaliveCommand: "command", flightEnabled: false });
  await f.gateway.probe(); f.gateway.noteOperatorActivity();
  for (let i = 0; i < 4; i++) {
    await f.advance(8000); f.gateway.noteOperatorActivity();
    assert.equal(f.gateway.snapshot().connected, true);
  }
  assert.equal(f.sockets.filter(s => s.port === 53005).length, 1);
  assert.ok(f.packets.every(p => p.socket.port === 53005));
  assert.equal(f.gateway.snapshot().keepalive.command, "command");
  assert.equal(f.gateway.snapshot().flightEnabled, false);
});

test("stop and land remain transmissible in direct-channel quarantine but cannot accept a delayed ok as confirmation", async t => {
  const f = controlled(t); await f.gateway.probe(); f.hold.add("forward 20");
  const moving = f.gateway.command("forward_20", "COMANDAR TELLO forward_20");
  const failed = assert.rejects(moving, /7000 ms/); await flush();
  const old = f.packets.at(-1); await f.advance(7000); await failed;
  for (const action of ["stop", "land"]) {
    const recovery = f.gateway.command(action, `COMANDAR TELLO ${action}`);
    const unconfirmed = assert.rejects(recovery, /enviada durante quarentena/);
    f.reply(old); await flush(); await unconfirmed;
    assert.equal(f.commands().at(-1), action);
    assert.equal(f.gateway.snapshot().lastCommand.state, "uncertain");
    assert.equal(f.gateway.snapshot().connected, false);
    assert.equal(f.gateway.snapshot().uncertainCommand.action, "forward_20");
  }
});

test("fixed channel drops delayed video acknowledgements before starting the next request", async t => {
  const f = controlled(t); await f.gateway.probe();
  const video = { enabled: true, running: false,
    async start() { this.running = true; }, async stop() { this.running = false; },
    snapshot() { return { enabled: true, running: this.running }; } };
  const started = f.gateway.startVideo(video); await flush();
  const stream = f.packets.at(-1);
  f.hold.add("command"); const probe = f.gateway.probe();
  f.reply(stream); await f.advance(2499);
  assert.equal(f.packets.at(-1), stream);
  await f.advance(1); await started;
  const sdk = f.packets.at(-1); assert.equal(sdk.command, "command");
  f.reply(sdk); await probe;
  assert.equal(f.gateway.snapshot().connected, true);
});

test("control socket closure invalidates SDK and its error listener remains installed", async t => {
  const f = fixture(t); await f.gateway.probe();
  const socket = f.sockets.find(s => s.port === 9000);
  socket.emit("close"); assert.equal(f.gateway.snapshot().connected, false);
  socket.emit("error", new Error("late close error"));
  assert.equal(socket.listenerCount("error"), 1);
});

function controlledBridge(t) {
  const f = controlled(t, { routerMode: true, relayToken: "test-only-bridge-token", flightEnabled: false,
    localAddress: "192.168.4.2", interfaces: () => ({ wifi: [{ family: "IPv4", address: "192.168.4.2" }] }) });
  f.gateway.host = "192.168.4.1"; // Address already established by discovery (tested separately).
  return f;
}

test("TT bridge supervises SDK using authenticated command acknowledgements without renewing battery or allowing flight", async t => {
  const f = controlledBridge(t);
  await f.gateway.probe(); f.gateway.noteOperatorActivity();
  const batteryAt = f.gateway.snapshot().batteryUpdatedAt;
  for (let cycle = 0; cycle < 5; cycle++) {
    await f.advance(8000);
    const status = f.gateway.snapshot();
    assert.equal(f.commands().at(-1), "test-only-bridge-token|command");
    assert.equal(status.connected, true);
    assert.equal(status.keepalive.active, true);
    assert.equal(status.keepalive.command, "command");
    assert.equal(status.keepalive.lastSentAt, status.serverTime);
    assert.equal(status.sdkConfirmedAt, status.serverTime);
    assert.equal(status.batteryUpdatedAt, batteryAt);
    assert.equal(status.batteryFresh, false);
    assert.equal(status.stateListening, false);
    assert.equal(status.flightEnabled, false);
    f.gateway.noteOperatorActivity();
  }
  assert.deepEqual(f.commands(), ["test-only-bridge-token|command", "test-only-bridge-token|battery?",
    ...Array(5).fill("test-only-bridge-token|command")]);
  await assert.rejects(f.gateway.command("takeoff", "COMANDAR TELLO takeoff"), /desativados/);
});

test("TT bridge supervision requires a real ok; timeout, rejection and late ACK never simulate connection or retry", async t => {
  for (const result of ["timeout", "error"]) {
    const f = controlledBridge(t);
    await f.gateway.probe(); f.gateway.noteOperatorActivity();
    f.hold.add("test-only-bridge-token|command");
    await f.advance(8000);
    const pending = f.packets.at(-1);
    assert.equal(f.gateway.snapshot().lastSeen, 1000); // Sending alone never renews SDK confirmation.
    if (result === "timeout") await f.advance(2500);
    else { f.reply(pending, "error"); await flush(); }
    assert.equal(f.gateway.snapshot().connected, false);
    assert.equal(f.gateway.snapshot().keepalive.active, false);
    assert.match(f.gateway.snapshot().lastError, /command/);
    f.reply(pending); await flush();
    assert.equal(f.gateway.snapshot().connected, false);
    f.gateway.noteOperatorActivity(); await f.advance(10000);
    assert.equal(f.commands().length, 3);
    f.hold.clear(); await f.gateway.probe();
    assert.equal(f.gateway.snapshot().connected, true);
    await f.advance(8000);
    assert.equal(f.gateway.snapshot().connected, true);
    assert.equal(f.commands().at(-1), "test-only-bridge-token|command");
  }
});

test("TT bridge supervision stops after operator inactivity despite successful acknowledgements", async t => {
  const f = controlledBridge(t);
  await f.gateway.probe();
  await f.advance(1000); assert.equal(f.commands().length, 2);
  f.gateway.noteOperatorActivity();
  await f.advance(25000);
  assert.equal(f.commands().length, 5);
  assert.equal(f.gateway.snapshot().keepalive.active, false);
  assert.match(f.gateway.snapshot().keepalive.reason, /atividade recente/);
  await f.advance(30000);
  assert.equal(f.commands().length, 5);
});

test("flight state requires corroborating telemetry trends and expires rather than asserting flight from ACK/height", async t => {
  const f = controlled(t); await f.gateway.start();
  f.state("bat:70;h:100;"); assert.equal(f.gateway.snapshot().flightState, "unknown");
  f.state("bat:70;h:100;tof:110;time:1;"); await f.advance(500);
  f.state("bat:70;h:101;tof:111;time:2;"); await f.advance(500);
  f.state("bat:70;h:102;tof:112;time:2;"); assert.equal(f.gateway.snapshot().flightState, "likely_airborne");
  f.state("bat:70;h:0;tof:0;time:3;"); await f.advance(1000);
  f.state("bat:70;h:0;tof:0;time:3;"); await f.advance(1000);
  f.state("bat:70;h:0;tof:0;time:3;"); assert.equal(f.gateway.snapshot().flightState, "likely_grounded");
  await f.advance(5001); assert.equal(f.gateway.snapshot().flightState, "unknown");
});
