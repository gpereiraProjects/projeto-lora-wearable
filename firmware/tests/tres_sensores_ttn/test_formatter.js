const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync(path.join(__dirname, 'ttn_payload_formatter.js'), 'utf8'),
  context
);
const decode = context.decodeUplink;

const v2 = Buffer.alloc(24);
v2.writeInt32BE(38716294, 0);
v2.writeInt32BE(-9123456, 4);
v2.writeInt16BE(125, 8);
v2.writeInt16BE(230, 10);
v2[12] = 7;
v2.writeInt16BE(140, 13);
v2.writeInt16BE(-419, 15);
v2.writeInt16BE(353, 17);
v2[19] = 0x27; // v2 + GPS + altitude + velocidade
v2.writeUInt16BE(2048, 20);
v2[22] = 72;
v2[23] = 0x07; // amostra, sinal e BPM validos
const data = decode({ fPort: 2, bytes: [...v2] }).data;
assert.equal(data.payload_format, 'v2_gps_acc_ecg');
assert.equal(data.latitude, 38.716294);
assert.equal(data.longitude, -9.123456);
assert.deepEqual(
  [data.acc_delta_peak_x_mg, data.acc_delta_peak_y_mg, data.acc_delta_peak_z_mg],
  [140, -419, 353]
);
assert.equal(data.ecg_adc_raw, 2048);
assert.equal(data.ecg_bpm, 72);
assert.equal(data.ecg_signal_ok, true);

v2[23] = 0; // a leitura anterior nao pode permanecer valida
const invalid = decode({ fPort: 2, bytes: [...v2] }).data;
assert.equal(invalid.ecg_adc_raw, null);
assert.equal(invalid.ecg_bpm, null);
assert.equal(invalid.ecg_signal_ok, false);

for (const historical of [
  'AAAAAAAAAAAAAAAAAAaIBa4GhwA=',
  'AAAAAAAAAAAAAAAAAAdVBaUFlgA=',
  'AAAAAAAAAAAAAAAAAAd0BPQGhgA=',
  'AAAAAAAAAAAAAAAAAACM/l0BYQA='
]) {
  const old = decode({ fPort: 1, bytes: [...Buffer.from(historical, 'base64')] }).data;
  assert.equal(old.payload_format, 'legacy_unversioned');
  assert.equal(old.acc_delta_peak_x_mg, null);
  assert.equal(old.ecg_bpm, null);
}
const v1 = Buffer.alloc(20);
v1.writeInt16BE(-120, 13);
v1[19] = 0x10;
const oldMarked = decode({ fPort: 1, bytes: [...v1] }).data;
assert.equal(oldMarked.payload_format, 'v1_acc_delta_mg');
assert.equal(oldMarked.acc_delta_peak_x_mg, -120);
assert.equal(oldMarked.ecg_bpm, null);
assert.ok(decode({ fPort: 1, bytes: [...v2] }).errors.length);
v2[19] = 0;
assert.ok(decode({ fPort: 2, bytes: [...v2] }).errors.length);
console.log('Formatter: v2, dados invalidos e 4 uplinks historicos OK');
