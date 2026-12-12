import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { DroneAdapter, MavlinkReader, MissionManager, checksum } from './drone.js';
function frame(id, payload, v2 = false, system = 1) {
  const header = v2 ? Buffer.from([253, payload.length, 0, 0, 0, system, 1, id, 0, 0]) : Buffer.from([254, payload.length, 0, system, 1, id]);
  const data = Buffer.concat([header, payload]), crc = Buffer.alloc(2);
  crc.writeUInt16LE(checksum(data.subarray(1), ({0:50, 1:124, 24:24, 33:104})[id]));
  return Buffer.concat([data, crc]);
}
function heartbeat() { const b = Buffer.alloc(9); b[4] = 2; b[5] = 3; b[7] = 3; b[8] = 3; return b; }
function ready(adapter) {
  const reader = new MavlinkReader(m => adapter.receive(m));
  adapter.state.transportConnected = true;
  reader.push(frame(0, heartbeat()));
  const p = Buffer.alloc(28); p.writeInt32LE(400000000, 4); p.writeInt32LE(-80000000, 8); p.writeInt32LE(12345, 16);
  reader.push(frame(33, p));
  const gps = Buffer.alloc(30); gps[28] = 3; gps[29] = 12;
  reader.push(frame(24, gps));
}
test('MAVLink v1/v2: fragmentation, noise, CRC and zero truncation', () => {
  const messages = [], reader = new MavlinkReader(m => messages.push(m));
  const b = frame(0, heartbeat());
  reader.push(Buffer.concat([Buffer.from([1,2,3]), b.subarray(0, 7)]));
  assert.equal(messages.length, 0);
  reader.push(b.subarray(7));
  const bad = Buffer.from(b); bad[8] ^= 1; reader.push(bad);
  reader.push(frame(33, Buffer.from([1]), true));
  assert.deepEqual(messages.map(m => m.id), [0,33]);
  assert.equal(messages[1].payload.length, 28);
  const signed = frame(0, heartbeat(), true); signed[2] = 1;
  reader.push(Buffer.concat([signed, Buffer.alloc(13)]));
  assert.equal(messages.length, 2);
});
test('target isolation, units and stale heartbeat/position', () => {
  let now = 10000;
  const adapter = new DroneAdapter({clock: () => now});
  new MavlinkReader(m => adapter.receive(m)).push(frame(0, heartbeat(), false, 2));
  assert.equal(adapter.snapshot().heartbeat, null);
  ready(adapter);
  assert.equal(adapter.snapshot().connected, true);
  assert.equal(adapter.snapshot().position.relativeAltitudeM, 12.345);
  now += 5001;
  assert.equal(adapter.snapshot().connected, false);
  assert.equal(adapter.snapshot().positionFresh, false);
});
test('draft approval requires exact confirmation, fresh GPS and bounded destination; never executes', () => {
  let now = 10000;
  const adapter = new DroneAdapter({clock: () => now}), manager = new MissionManager(adapter, () => now), user = {id:'operator'};
  assert.throws(() => manager.create({latitude:'40', longitude:-8, relativeAltitudeM:10}, user));
  const m = manager.create({latitude:40.0001, longitude:-8, relativeAltitudeM:10}, user);
  assert.throws(() => manager.approve(m.id, `APROVAR SIMULACAO ${m.id}`, user));
  ready(adapter);
  assert.throws(() => manager.approve(m.id, 'sim', user));
  assert.equal(manager.approve(m.id, `APROVAR SIMULACAO ${m.id}`, user).status, 'approved_for_simulation');
  assert.throws(() => manager.approve(m.id, `APROVAR SIMULACAO ${m.id}`, user));
  const far = manager.create({latitude:41, longitude:-8, relativeAltitudeM:10}, user);
  assert.throws(() => manager.approve(far.id, `APROVAR SIMULACAO ${far.id}`, user), /500 m/);
  const expired = manager.create({latitude:40, longitude:-8, relativeAltitudeM:10}, user);
  now += 300001;
  assert.throws(() => manager.approve(expired.id, `APROVAR SIMULACAO ${expired.id}`, user), /expirado/);
});
test('TCP receives valid heartbeat with zero bytes transmitted and closes cleanly', async () => {
  let bytes = 0, peer;
  const server = net.createServer(socket => {
    peer = socket;
    socket.on('data', b => { bytes += b.length; });
    socket.write(frame(0, heartbeat()));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const adapter = new DroneAdapter({enabled:true, endpoint:`tcp://127.0.0.1:${server.address().port}`});
  try {
    adapter.start();
    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => { clearInterval(poll); reject(new Error('No heartbeat')); }, 2000);
      const poll = setInterval(() => { if (adapter.snapshot().connected) { clearTimeout(deadline); clearInterval(poll); resolve(); } }, 10);
    });
    assert.equal(bytes, 0);
    assert.equal(adapter.snapshot().readOnly, true);
  } finally {
    adapter.stop(); peer?.destroy();
    await new Promise(resolve => server.close(resolve));
  }
});
