import { gpsConfig } from "../config.js";
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";

export const GPS_DEVICE_ID = "drone-tt-01";
export const GPS_OFFLINE_MS = 10_000;
export const GPS_RETENTION_DAYS = 7;
export const gpsInputSchema = z.object({
  deviceId: z.literal(GPS_DEVICE_ID),
  bootId: z.uuid().transform(id => id.toLowerCase()),
  sequence: z.number().int().min(0).max(4294967295),
  fix: z.boolean(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  altitude: z.number().min(-1000).max(50000).nullable(),
  speed: z.number().min(0).max(400).nullable(),
  satellites: z.number().int().min(0).max(100).nullable(),
  hdop: z.number().min(0).max(100).nullable(),
  fixAgeMs: z.number().int().min(0).max(5000).nullable(),
  timestamp: z.iso.datetime().nullable(),
}).strict().superRefine((s, ctx) => {
  const fail = message => ctx.addIssue({ code: "custom", message });
  if (s.fix && (s.latitude === null || s.longitude === null || s.fixAgeMs === null))
    fail("Fix exige coordenadas e idade da medição");
  if (!s.fix && [s.latitude, s.longitude, s.altitude, s.speed, s.hdop, s.fixAgeMs].some(v => v !== null))
    fail("Sem fix, os campos de posição devem ser null");
});

const hash = value => createHash("sha256").update(value).digest("hex");
export function gpsError(status, message) { return Object.assign(new Error(message), { status }); }
const emptyDrone = () => ({ deviceId: GPS_DEVICE_ID, source: "esp32-gps", lastSeen: null, currentBootId: null, latest: null, lastPosition: null });
function checkSequence(drone, session, s, payloadHash) {
  if (!session) return false;
  if (drone.currentBootId !== s.bootId) throw gpsError(409, "Arranque antigo; amostra rejeitada");
  if (s.sequence === session.sequence && session.payloadHash === payloadHash) return true;
  if (s.sequence > session.sequence) return false;
  throw gpsError(409, "Sequência repetida, alterada ou fora de ordem");
}
function nextDrone(drone, s, now) {
  const report = { ...s, gpsTimestamp: s.timestamp, timestamp: new Date(now).toISOString() };
  return { ...drone, lastSeen: report.timestamp, currentBootId: s.bootId, latest: report,
    lastPosition: s.fix ? report : drone.lastPosition };
}

export class MemoryGpsRepository {
  drone = emptyDrone();
  sessions = new Map();
  samples = [];
  async init() { return structuredClone(this.drone); }
  async ingest(s, payloadHash, now) {
    const session = this.sessions.get(s.bootId);
    if (checkSequence(this.drone, session, s, payloadHash)) return { duplicate: true, drone: structuredClone(this.drone) };
    this.drone = nextDrone(this.drone, s, now);
    this.sessions.set(s.bootId, { sequence: s.sequence, payloadHash });
    this.samples.push(this.drone.latest);
    // The development repository is intentionally bounded; PostgreSQL archives seven days.
    this.samples = this.samples.filter(x => Date.parse(x.timestamp) >= now - GPS_RETENTION_DAYS * 86400000).slice(-1000);
    return { duplicate: false, drone: structuredClone(this.drone) };
  }
  async prune() {}
}

export class PostgresGpsRepository {
  constructor(pool) { this.pool = pool; }
  async init() {
    const sql = await readFile(new URL("../../migrations/001-drone-gps.sql", import.meta.url), "utf8");
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(72114001)");
      await c.query(sql);
      await c.query("COMMIT");
    } catch (e) { await c.query("ROLLBACK"); throw e; }
    finally { c.release(); }
    const { rows } = await this.pool.query("SELECT * FROM gps_drones WHERE device_id=$1", [GPS_DEVICE_ID]);
    return this.map(rows[0]);
  }
  map(r) {
    return { deviceId: r.device_id, source: r.source, lastSeen: r.last_seen?.toISOString() ?? null,
      currentBootId: r.current_boot_id, latest: r.latest, lastPosition: r.last_position };
  }
  async ingest(s, payloadHash, now) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const { rows } = await c.query("SELECT * FROM gps_drones WHERE device_id=$1 FOR UPDATE", [s.deviceId]);
      const drone = this.map(rows[0]);
      const session = (await c.query("SELECT last_sequence, payload_hash FROM drone_gps_sessions WHERE device_id=$1 AND boot_id=$2", [s.deviceId, s.bootId])).rows[0];
      const duplicate = checkSequence(drone, session && { sequence: Number(session.last_sequence), payloadHash: session.payload_hash }, s, payloadHash);
      if (duplicate) { await c.query("COMMIT"); return { duplicate: true, drone }; }
      const next = nextDrone(drone, s, now);
      await c.query(`INSERT INTO drone_gps_telemetry
        (device_id,boot_id,sequence,received_at,gps_timestamp,fix,latitude,longitude,altitude,speed,satellites,hdop,fix_age_ms)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [s.deviceId,s.bootId,s.sequence,next.lastSeen,s.timestamp,s.fix,s.latitude,s.longitude,s.altitude,s.speed,s.satellites,s.hdop,s.fixAgeMs]);
      await c.query(`INSERT INTO drone_gps_sessions VALUES($1,$2,$3,$4)
        ON CONFLICT(device_id,boot_id) DO UPDATE SET last_sequence=$3,payload_hash=$4`, [s.deviceId,s.bootId,s.sequence,payloadHash]);
      await c.query("UPDATE gps_drones SET last_seen=$2,current_boot_id=$3,latest=$4,last_position=$5 WHERE device_id=$1",
        [s.deviceId,next.lastSeen,s.bootId,JSON.stringify(next.latest),JSON.stringify(next.lastPosition)]);
      await c.query("COMMIT");
      return { duplicate: false, drone: next };
    } catch (e) { await c.query("ROLLBACK"); throw e; }
    finally { c.release(); }
  }
  async prune(now = Date.now()) {
    await this.pool.query("DELETE FROM drone_gps_telemetry WHERE received_at < $1", [new Date(now - GPS_RETENTION_DAYS * 86400000)]);
  }
}

export class DroneGps {
  drone = emptyDrone();
  queue = Promise.resolve();
  lastAcceptedAt = null;
  constructor(repository = new MemoryGpsRepository(), tokenHash = gpsConfig().tokenHash) {
    this.repository = repository;
    this.tokenHash = tokenHash;
    if (tokenHash && !/^[a-f0-9]{64}$/i.test(tokenHash)) throw new Error("DRONE_TT_TOKEN_SHA256 inválido");
  }
  async init() { this.drone = await this.repository.init(); await this.repository.prune(); }
  authenticate(header) {
    if (!this.tokenHash) throw gpsError(503, "Ingestão GPS desativada; configurar credencial do dispositivo");
    if (typeof header !== "string" || !header.startsWith("Bearer ") || header.length > 256 ||
      !timingSafeEqual(Buffer.from(hash(header.slice(7)), "hex"), Buffer.from(this.tokenHash, "hex")))
      throw gpsError(401, "Credencial do dispositivo inválida");
  }
  ingest(input, now = Date.now()) {
    const operation = this.queue.then(async () => {
      const s = gpsInputSchema.parse(input);
      const payloadHash = hash(JSON.stringify(s));
      // Exact retry of the current sample is idempotent, even if its GNSS time is now old.
      const same = this.drone.latest?.bootId === s.bootId && this.drone.latest?.sequence === s.sequence;
      if (!same && s.timestamp && Math.abs(now - Date.parse(s.timestamp)) > 300000)
        throw gpsError(422, "Timestamp GPS fora da janela de cinco minutos");
      if (!same && this.lastAcceptedAt !== null && now - this.lastAcceptedAt < 500)
        throw gpsError(429, "Cadência excessiva; enviar a cada dois segundos");
      const result = await this.repository.ingest(s, payloadHash, now);
      this.drone = result.drone;
      if (!result.duplicate) this.lastAcceptedAt = now;
      return result;
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
  snapshot(now = Date.now()) {
    const elapsed = this.drone.lastSeen ? now - Date.parse(this.drone.lastSeen) : Infinity;
    const { currentBootId: _boot, ...drone } = this.drone;
    return [{ ...drone, state: elapsed >= 0 && elapsed < GPS_OFFLINE_MS ? "online" : "offline",
      gpsFresh: elapsed >= 0 && !!drone.latest?.fix && elapsed + drone.latest.fixAgeMs <= 5000 &&
        (!drone.latest.gpsTimestamp || Math.abs(now - Date.parse(drone.latest.gpsTimestamp)) <= 5000),
      flightState: "unknown", serverTime: new Date(now).toISOString() }];
  }
}
