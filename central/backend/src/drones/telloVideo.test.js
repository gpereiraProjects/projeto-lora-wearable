import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createSocket } from "node:dgram";
import { spawn, spawnSync } from "node:child_process";
import express from "express";
import { TelloVideoGateway, monitorTelloVideo } from "./telloVideo.js";
import { mountTelloRoutes } from "./telloGateway.js";

function fixture(options = {}) {
  const child = new EventEmitter(), logs = [];
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
  child.exitCode = null; child.signalCode = null; child.killed = false;
  child.kill = () => { child.killed = true; queueMicrotask(() => { child.exitCode = 0; child.emit("exit", 0); child.emit("close", 0, null); }); return true; };
  let args, spawnOptions;
  const gateway = new TelloVideoGateway({ enabled: true, log: text => logs.push(text),
    spawn: (_file, nextArgs, nextOptions) => { args = nextArgs; spawnOptions = nextOptions; queueMicrotask(() => child.emit("spawn")); return child; }, ...options });
  return { gateway, child, logs, args: () => args, spawnOptions: () => spawnOptions };
}

test("FFmpeg reads raw H264 over UDP with low latency options", async () => {
  const f = fixture(); await f.gateway.start();
  const args = f.args();
  for (const [flag, value] of [["-fflags", "nobuffer"], ["-flags", "low_delay"], ["-probesize", "32768"], ["-analyzeduration", "0"], ["-f", "h264"], ["-i", "udp://0.0.0.0:11111?overrun_nonfatal=1&fifo_size=50000000"]]) assert.equal(args[args.indexOf(flag) + 1], value);
  assert.equal(f.spawnOptions().stdio[0], "ignore");
  await f.gateway.stop(); assert.equal(f.child.killed, true);
});

test("warnings are retained for diagnosis but only unexpected exit is reported as error", async () => {
  const f = fixture(); await f.gateway.start();
  f.child.stderr.emit("data", Buffer.from("non-existing PPS\ndecode_slice_header error\n"));
  assert.equal(f.gateway.snapshot().lastError, null);
  f.child.exitCode = 69; f.child.emit("close", 69, null);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(f.gateway.snapshot().lastError, /código 69/);
  assert.match(f.gateway.snapshot().lastError, /decode_slice_header error/);
  assert.match(f.logs[0], /non-existing PPS/);
});

test("video status tracks frames and signal loss without reusing stale frames", async () => {
  let now = 100000; const f = fixture({ clock: () => now, signalTimeoutMs: 10000 });
  await f.gateway.start(); assert.equal(f.gateway.snapshot().signal, "loading");
  f.gateway.accept(Buffer.from([0xff, 0xd8, 1, 0xff, 0xd9])); assert.equal(f.gateway.snapshot().signal, "live");
  now += 10001; assert.equal(f.gateway.snapshot().signal, "no_signal"); assert.match(f.gateway.snapshot().lastError, /Sem frames/);
  await f.gateway.stop(); assert.equal(f.gateway.snapshot().lastFrameAt, null);
});

test("stop escalates to SIGKILL and waits for process closure", async () => {
  const f = fixture({ stopTimeoutMs: 10 }); await f.gateway.start(); const signals = [];
  let killed; const escalation = new Promise(resolve => { killed = resolve; });
  f.child.kill = signal => { signals.push(signal); if (signal === "SIGKILL") killed(); return true; };
  let stopped = false; const stopping = f.gateway.stop().then(() => { stopped = true; });
  await escalation; assert.equal(stopped, false);
  f.child.signalCode = "SIGKILL"; f.child.emit("close", null, "SIGKILL");
  await stopping; assert.deepEqual(signals, ["SIGTERM", "SIGKILL"]);
});

test("watchdog retries twice, reports failure and releases the child", async () => {
  const f = fixture(); await f.gateway.start(); let retries = 0;
  f.gateway.startWatchdog(async (valid, sent) => { assert.equal(valid(), true); retries++; sent(); }, { timeoutMs: 10 });
  await new Promise(resolve => setTimeout(resolve, 70));
  assert.equal(retries, 2); assert.equal(f.gateway.running, false);
  assert.match(f.gateway.snapshot().lastError, /Sem pacotes de vídeo na porta UDP 11111/);
  assert.equal(f.child.killed, true);
});

test("first frame cancels the watchdog and is logged", async () => {
  const f = fixture(); await f.gateway.start(); let retries = 0;
  f.gateway.startWatchdog(async () => { retries++; }, { timeoutMs: 10 });
  f.gateway.accept(Buffer.from([0xff, 0xd8, 1, 0xff, 0xd9]));
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(retries, 0); assert.match(f.logs.join("\n"), /primeiro fotograma em/);
  await f.gateway.stop();
});

test("stop invalidates a recovery already in progress", async () => {
  const f = fixture(); await f.gateway.start(); let release, valid;
  const entered = new Promise(resolve => { f.gateway.startWatchdog(async check => { valid = check; resolve(); await new Promise(done => { release = done; }); }, { timeoutMs: 10 }); });
  await entered; await f.gateway.stop(); assert.equal(valid(), false); release();
});

test("FFmpeg converts a continuous raw H264 stream without timestamp failures", { timeout: 18000 }, async t => {
  const encoders = spawnSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8", windowsHide: true });
  if (encoders.error || encoders.status !== 0 || !encoders.stdout.includes("libx264")) return t.skip("FFmpeg com libx264 indisponível");
  const reserved = createSocket("udp4");
  await new Promise(resolve => reserved.bind(0, "127.0.0.1", resolve));
  const port = reserved.address().port;
  await new Promise(resolve => reserved.close(resolve));
  const gateway = new TelloVideoGateway({ enabled: true, port, log() {} });
  let writes = 0;
  await gateway.start();
  gateway.clients.add({ write() { writes++; }, end() {} });
  const sender = spawn("ffmpeg", ["-loglevel", "error", "-re", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-g", "30", "-f", "h264", `udp://127.0.0.1:${port}?pkt_size=1200`], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  let senderError = ""; sender.stderr.on("data", chunk => { senderError += chunk; });
  try {
    const deadline = Date.now() + 10000;
    while (writes < 30 && gateway.running && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok(writes >= 30, `menos de 10 frames: ${gateway.stderrTail} ${senderError}`);
    const firstWrites = writes;
    await new Promise(resolve => setTimeout(resolve, 1000));
    assert.ok(writes > firstWrites, "a conversão deixou de produzir frames");
    assert.equal(gateway.snapshot().signal, "live");
    assert.doesNotMatch(gateway.stderrTail, /Invalid pts|Error encoding a frame/i);
  } finally {
    sender.kill(); await gateway.stop();
  }
});

test("loss of Tello connection stops video and monitor is cancelled on shutdown", async () => {
  let tick, cancelled = false, calls = 0;
  const video = { running: true }, tello = { snapshot: () => ({ connected: false }), async stopVideo() { calls++; video.running = false; } };
  const cancel = monitorTelloVideo(tello, video, { schedule: fn => { tick = fn; return 1; }, cancel: () => { cancelled = true; } });
  tick(); await Promise.resolve(); assert.equal(calls, 1); assert.equal(video.running, false);
  cancel(); assert.equal(cancelled, true);
});

test("authenticated HTTP endpoint starts with listener and streams MJPEG", async t => {
  const f = fixture(); const app = express();
  const tello = { noteOperatorActivity() {}, async startVideo(video) { return video.start(); } };
  mountTelloRoutes(app, tello, req => req.headers["x-role"] === "operator" ? { role: "operator" } : null, f.gateway);
  const server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  t.after(async () => { await f.gateway.stop(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}/api/tello/video`;
  assert.equal((await fetch(base)).status, 403);
  const headers = { "x-role": "operator" };
  const start = await fetch(`${base}/start`, { method: "POST", headers });
  assert.equal(start.status, 200); assert.equal((await start.json()).running, true); assert.match(f.args().join(" "), /udp:\/\/0.0.0.0:11111/);
  const response = await fetch(base, { headers }); assert.match(response.headers.get("content-type"), /multipart\/x-mixed-replace/);
  const reader = response.body.getReader(); f.gateway.accept(Buffer.from([0xff, 0xd8, 1, 0xff, 0xd9]));
  assert.match(Buffer.from((await reader.read()).value).toString("latin1"), /--frame\r\nContent-Type: image\/jpeg/);
  await reader.cancel();
});
