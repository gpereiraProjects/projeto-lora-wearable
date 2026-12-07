import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { TelloVideoGateway } from "./telloVideo.js";

function childFixture() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.exitCode = null;
  child.killed = false;
  child.signals = [];
  child.kill = signal => {
    child.signals.push(signal);
    child.killed = true;
    queueMicrotask(() => { child.exitCode = 0; child.emit("exit", 0, signal); });
    return true;
  };
  return child;
}

test("video receiver binds to configured interface and keeps frames bounded", async () => {
  const child = childFixture(); let args;
  const gateway = new TelloVideoGateway({ enabled: true, bindAddress: "192.168.10.2", maxFrameBytes: 1024,
    spawn: (_file, nextArgs) => { args = nextArgs; return child; } });
  await gateway.start();
  assert.ok(args.some(value => value.startsWith("udp://192.168.10.2:11111?")));
  gateway.accept(Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(900, 0x31)]));
  assert.ok(gateway.buffer.length <= 1024);
  gateway.accept(Buffer.alloc(200, 0x31));
  assert.equal(gateway.buffer.length, 0, "oversized unterminated JPEG is discarded");
  await gateway.stop();
});

test("oversized JPEG frame is dropped while the next valid frame is retained", async () => {
  const gateway = new TelloVideoGateway({ enabled: true, maxFrameBytes: 1024, spawn: () => childFixture() });
  let written = 0;
  gateway.clients.add({ write: () => { written++; }, end() {} });
  const oversized = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(1100, 0x31), Buffer.from([0xff, 0xd9])]);
  const valid = Buffer.from([0xff, 0xd8, 0x01, 0xff, 0xd9]);
  gateway.accept(Buffer.concat([oversized, valid]));
  assert.equal(written, 3);
  assert.deepEqual(gateway.frame, valid);
  assert.equal(gateway.buffer.length, 0);
});

test("shutdown ends clients and terminates FFmpeg cleanly", async () => {
  const child = childFixture();
  const gateway = new TelloVideoGateway({ enabled: true, spawn: () => child });
  await gateway.start();
  let clientEnded = false;
  gateway.clients.add({ end() { clientEnded = true; } });
  await gateway.stop();
  assert.deepEqual(child.signals, ["SIGTERM"]);
  assert.equal(gateway.process, null);
  assert.equal(gateway.running, false);
  assert.equal(clientEnded, true);
  assert.equal(gateway.clients.size, 0);
});

test("video receiver explicitly falls back to all interfaces when no bind is configured", async () => {
  const child = childFixture(); let args;
  const gateway = new TelloVideoGateway({ enabled: true, spawn: (_file, nextArgs) => { args = nextArgs; return child; } });
  await gateway.start();
  assert.ok(args.some(value => value.startsWith("udp://0.0.0.0:11111?")));
  await gateway.stop();
});
