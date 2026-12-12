import { test } from "node:test";
import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { probeTello } from "./telloProbe.js";

const bind = (s, port = 0) => new Promise(resolve => s.bind(port, "127.0.0.1", resolve));
async function fixture(t) {
  const peer = createSocket("udp4"), receiver = createSocket("udp4");
  await bind(peer); await bind(receiver); const statePort = receiver.address().port; receiver.close();
  const camera = createSocket("udp4"); await bind(camera); const videoPort = camera.address().port; camera.close();
  const commands = [], sourcePorts = [];
  peer.on("message", (packet, remote) => {
    const text = packet.toString(); commands.push(text); sourcePorts.push(remote.port);
    peer.send(text === "battery?" ? "77" : "ok", remote.port, remote.address);
    if (text === "battery?") peer.send("pitch:0;roll:0;bat:77;", statePort, remote.address);
    if (text === "streamon") peer.send(Buffer.from([0, 0, 0, 1, 0x67]), videoPort, remote.address);
  });
  t.after(() => peer.close());
  return { commands, sourcePorts, options: { host: "127.0.0.1", localAddress: "127.0.0.1", commandPort: peer.address().port, statePort, videoPort, durationMs: 60, timeoutMs: 200 } };
}
test("Tello ground probe receives battery/state/video and sends no flight commands", async t => {
  const f = await fixture(t); const report = await probeTello({ ...f.options, video: true });
  assert.equal(report.batteryPercent, 77); assert.equal(report.statePackets, 1);
  assert.equal(report.videoPackets, 1); assert.equal(report.videoStopped, true);
  assert.deepEqual(f.commands, ["command", "battery?", "streamon", "streamoff"]);
});
test("Tello default probe does not enable a video stream", async t => {
  const f = await fixture(t); const report = await probeTello(f.options);
  assert.equal(report.sdkConnected, true); assert.deepEqual(f.commands, ["command", "battery?"]);
  assert.equal(report.videoRequested, false);
});

test("Tello probe can reuse the known response port and keeps all SDK queries on it", async t => {
  const reserve = createSocket("udp4"); await bind(reserve);
  const localCommandPort = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  const f = await fixture(t);
  const report = await probeTello({ ...f.options, localCommandPort });
  assert.equal(report.localCommandPort, localCommandPort);
  assert.deepEqual(f.sourcePorts, [localCommandPort, localCommandPort]);
  await assert.rejects(probeTello({ ...f.options, localCommandPort: f.options.statePort }), /Porta UDP local/);
});
test("Tello probe rejects wildcard listeners and times out with an unreachable drone", async t => {
  await assert.rejects(probeTello({ localAddress: "0.0.0.0" }), /IPv4/);
  const f = await fixture(t);
  await assert.rejects(probeTello({ ...f.options, host: "127.0.0.2", timeoutMs: 30 }), /não respondeu/);
  assert.deepEqual(f.commands, []);
});
