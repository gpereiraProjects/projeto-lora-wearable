import net from 'node:net';
import dgram from 'node:dgram';
import { randomUUID } from 'node:crypto';

// Deliberately receive-only: no serializer or command transport is exposed.
const definitions = new Map([[0, [50, 9]], [1, [124, 31]], [24, [24, 52, 30]], [33, [104, 28]], [22, [220, 25]], [77, [143, 10, 3]], [253, [83, 54, 51]]]);
export function checksum(bytes, extra) {
  let crc = 0xffff;
  for (const byte of [...bytes, extra]) {
    let tmp = byte ^ (crc & 255);
    tmp ^= (tmp << 4) & 255;
    crc = ((crc >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4)) & 65535;
  }
  return crc;
}
export class MavlinkReader {
  buffer = Buffer.alloc(0);
  constructor(receive) { this.receive = receive; }
  push(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (this.buffer.length) {
      const start = this.buffer.findIndex(b => b === 0xfe || b === 0xfd);
      if (start < 0) { this.buffer = Buffer.alloc(0); return; }
      this.buffer = this.buffer.subarray(start);
      if (this.buffer.length < 10) return;
      const b = this.buffer, v2 = b[0] === 0xfd, header = v2 ? 10 : 6;
      const end = header + b[1], size = end + 2 + (v2 && (b[2] & 1) ? 13 : 0);
      if (b.length < size) return;
      const id = v2 ? b.readUIntLE(7, 3) : b[5], def = definitions.get(id);
      // Signed packets require key/replay verification, outside this initial adapter.
      if (def && !(v2 && b[2]) && b[1] <= def[1] &&
          (v2 || b[1] >= (def[2] ?? def[1])) &&
          checksum(b.subarray(1, end), def[0]) === b.readUInt16LE(end)) {
        const payload = Buffer.alloc(def[1]);
        b.copy(payload, 0, header, end); // MAVLink 2 trailing zero truncation
        this.receive({ id, systemId: b[v2 ? 5 : 3], componentId: b[v2 ? 6 : 4], payload });
      }
      this.buffer = b.subarray(size);
    }
  }
}
export class DroneAdapter {
  socket = null;
  retry = null;
  stopped = true;
  state = { transportConnected: false, heartbeat: null, position: null, gps: null, battery: null, lastError: null };
  constructor({ enabled = false, endpoint = 'tcp://127.0.0.1:5760', systemId = 1, componentId = 1, staleMs = 5000, clock = Date.now } = {}) {
    const url = new URL(endpoint);
    if (!['tcp:', 'udp:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) || !url.port)
      throw new Error('Endpoint SITL deve ser tcp/udp local com porta explícita');
    if (![systemId, componentId].every(n => Number.isInteger(n) && n > 0 && n < 256)) throw new Error('IDs MAVLink inválidos');
    Object.assign(this, { enabled, endpoint, url, systemId, componentId, staleMs, clock });
  }
  receive({ id, systemId, componentId, payload: p }) {
    if (systemId !== this.systemId || componentId !== this.componentId) return;
    const receivedAt = this.clock();
    if (id === 0 && p[4] !== 6 && p[5] === 3) this.state.heartbeat = {
      receivedAt, systemId, componentId, customMode: p.readUInt32LE(0), vehicleType: p[4],
      autopilot: p[5], baseMode: p[6], armed: !!(p[6] & 128), systemStatus: p[7],
    };
    if (!this.state.heartbeat) return;
    if (id === 33) this.state.position = { receivedAt, latitude: p.readInt32LE(4) / 1e7,
      longitude: p.readInt32LE(8) / 1e7, altitudeMslM: p.readInt32LE(12) / 1000,
      relativeAltitudeM: p.readInt32LE(16) / 1000, headingDeg: p.readUInt16LE(26) === 65535 ? null : p.readUInt16LE(26) / 100 };
    if (id === 24) this.state.gps = { receivedAt, fixType: p[28], satellites: p[29] === 255 ? null : p[29] };
    if (id === 1) this.state.battery = { receivedAt, voltageV: p.readUInt16LE(14) === 65535 ? null : p.readUInt16LE(14) / 1000,
      remainingPercent: p.readInt8(30) < 0 ? null : p.readInt8(30) };
  }
  snapshot() {
    const fresh = value => !!value && this.clock() - value.receivedAt <= this.staleMs;
    return structuredClone({ ...this.state, enabled: this.enabled, endpoint: this.endpoint,
      readOnly: true, simulationOnly: true, connected: this.state.transportConnected && fresh(this.state.heartbeat),
      positionFresh: fresh(this.state.position), gpsFresh: fresh(this.state.gps) });
  }
  start() {
    if (!this.enabled || !this.stopped) return;
    this.stopped = false;
    this.connect();
  }
  connect() {
    if (this.stopped) return;
    this.state = { transportConnected: false, heartbeat: null, position: null, gps: null, battery: null, lastError: null };
    const reader = new MavlinkReader(message => this.receive(message));
    const udp = this.url.protocol === 'udp:';
    const socket = udp ? dgram.createSocket('udp4') : new net.Socket();
    this.socket = socket;
    socket.on('error', error => { this.state.lastError = error.code ?? error.message; if (udp) socket.close(); });
    socket.on('close', () => {
      this.state.transportConnected = false;
      if (!this.stopped) this.retry = setTimeout(() => this.connect(), 2000);
    });
    if (udp) {
      socket.on('message', (data, remote) => { if (remote.address === '127.0.0.1') reader.push(data); });
      socket.bind(Number(this.url.port), '127.0.0.1', () => { this.state.transportConnected = true; });
    } else {
      socket.on('data', data => reader.push(data));
      socket.setTimeout(10000, () => socket.destroy());
      socket.connect(Number(this.url.port), '127.0.0.1', () => { this.state.transportConnected = true; });
    }
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    if (this.socket) this.url.protocol === 'udp:' ? this.socket.close() : this.socket.destroy();
    this.socket = null;
    this.state.transportConnected = false;
  }
}
export class MissionManager {
  missions = new Map();
  constructor(adapter, clock = Date.now) { this.adapter = adapter; this.clock = clock; }
  create(destination, operator) {
    if (!destination || !['latitude', 'longitude', 'relativeAltitudeM'].every(k => typeof destination[k] === 'number' && Number.isFinite(destination[k])) ||
      Math.abs(destination.latitude) > 90 || Math.abs(destination.longitude) > 180 || destination.relativeAltitudeM < 2 || destination.relativeAltitudeM > 50)
      throw new Error('Destino inválido: latitude ±90, longitude ±180, altitude relativa 2–50 m');
    if (this.missions.size >= 100) throw new Error('Limite de 100 rascunhos; reiniciar para limpar');
    const mission = { id: randomUUID(), destination: { latitude: destination.latitude, longitude: destination.longitude, relativeAltitudeM: destination.relativeAltitudeM },
      status: 'draft', simulationOnly: true, createdAt: this.clock(), createdBy: operator.id, expiresAt: this.clock() + 300000 };
    this.missions.set(mission.id, mission);
    return structuredClone(mission);
  }
  approve(id, confirmation, operator) {
    const m = this.missions.get(id), s = this.adapter.snapshot();
    if (!m || m.status !== 'draft' || m.expiresAt < this.clock()) throw new Error('Rascunho inexistente, expirado ou já aprovado');
    if (confirmation !== `APROVAR SIMULACAO ${id}`) throw new Error('Confirmação explícita obrigatória');
    if (!s.connected || !s.positionFresh || !s.gpsFresh || s.gps.fixType < 3) throw new Error('Heartbeat, posição e GPS 3D recentes obrigatórios');
    const p = s.position;
    if (!Number.isFinite(p.latitude) || !Number.isFinite(p.longitude) || Math.abs(p.latitude) > 90 || Math.abs(p.longitude) > 180) throw new Error('Posição inválida');
    const rad = n => n * Math.PI / 180;
    const a = Math.sin(rad(m.destination.latitude - p.latitude) / 2) ** 2 + Math.cos(rad(p.latitude)) * Math.cos(rad(m.destination.latitude)) * Math.sin(rad(m.destination.longitude - p.longitude) / 2) ** 2;
    if (6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, a))) > 500) throw new Error('Destino fora do raio simulado de 500 m');
    Object.assign(m, { status: 'approved_for_simulation', approvedBy: operator.id, approvedAt: this.clock() });
    return structuredClone(m);
  }
}
export function mountDroneRoutes(app, adapter, missions, user, beforeApprove = async () => {}) {
  app.get('/api/drone/status', (_q, r) => r.json(adapter.snapshot()));
  app.get('/api/drone/telemetry', (_q, r) => r.json(adapter.snapshot()));
  app.get('/api/drone/missions', (_q, r) => r.json([...missions.missions.values()].map(m => ({ ...structuredClone(m), expired: m.expiresAt < missions.clock() }))));
  app.post('/api/drone/missions', (q, r) => r.status(201).json(missions.create(q.body?.destination, user(q))));
  app.post('/api/drone/missions/:id/approve', async (q, r) => {
    await beforeApprove(missions.missions.get(q.params.id));
    r.json(missions.approve(q.params.id, q.body?.confirmation, user(q)));
  });
}
