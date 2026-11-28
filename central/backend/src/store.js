import pg from "pg";
import { readFile } from "node:fs/promises";

const workSchema = new URL("../migrations/002-users-work.sql", import.meta.url);
const taskCatalog = new URL("../migrations/003-task-catalog.sql", import.meta.url);
const dockerDatabaseUrl = "postgres://guardian:CHANGE_ME_DEV_ONLY@localhost:55432/guardian";

export function configuredDockerDatabase() {
  try {
    const url = process.env.DATABASE_URL ?? dockerDatabaseUrl;
    const { host, port, database } = new pg.Client({ connectionString: url }).connectionParameters;
    return ["localhost", "127.0.0.1", "::1"].includes(host) && port === 55432 && database === "guardian";
  } catch {
    return false;
  }
}

export class Store {
  pool;
  constructor(memory) {
    this.pool = memory
      ? null
      : new pg.Pool({
          connectionString: process.env.GUARDIAN_DOCKER_DATABASE === "1" && !configuredDockerDatabase()
            ? dockerDatabaseUrl
            : process.env.DATABASE_URL ?? dockerDatabaseUrl,
          connectionTimeoutMillis: 5000,
        });
  }
  async init() {
    if (!this.pool) return null;
    await this.pool.query(
      "CREATE TABLE IF NOT EXISTS guardian_state (id integer PRIMARY KEY CHECK (id=1), data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE IF NOT EXISTS telemetry (id uuid PRIMARY KEY, device_id text NOT NULL, recorded_at timestamptz NOT NULL, data jsonb NOT NULL); CREATE INDEX IF NOT EXISTS telemetry_device_time ON telemetry(device_id, recorded_at DESC)",
    );
    await this.pool.query(await readFile(workSchema, "utf8"));
    await this.pool.query(await readFile(taskCatalog, "utf8"));
    const { rows: [snapshot] } = await this.pool.query(`SELECT data,
        (SELECT COALESCE(jsonb_agg(details ORDER BY display_order), '[]') FROM devices) AS devices,
        (SELECT COALESCE(jsonb_agg(details ORDER BY display_order), '[]') FROM work_sessions) AS sessions
      FROM guardian_state WHERE id = 1`);
    if (!snapshot) return null;
    // Older snapshots contain the devices and sessions until the first successful save.
    const { data, devices, sessions } = snapshot;
    return { ...data, tasks: await this.tasks(), devices: data.devices ?? devices, sessions: data.sessions ?? sessions };
  }
  async tasks() {
    const { rows } = await this.pool.query('SELECT id, name FROM task ORDER BY id COLLATE "C"');
    return rows;
  }
  async technicians() {
    const { rows } = await this.pool.query("SELECT id, name, email FROM users WHERE role = 'technician' ORDER BY name, id");
    return rows;
  }
  savedIds = new Set();
  async save(s, unusedDefaults = [], deletedSimulationId) {
    if (!this.pool) return;
    const c = await this.pool.connect();
    const fresh = s.telemetry.filter((t) => !this.savedIds.has(t.id));
    try {
      await c.query("BEGIN");
      if (deletedSimulationId) {
        await c.query(`DELETE FROM telemetry USING devices
          WHERE telemetry.device_id = devices.id AND devices.source = 'simulated'
            AND devices.details->>'simulationRunId' = $1`, [deletedSimulationId]);
        const { rows: deletedWorks } = await c.query(`DELETE FROM work_sessions
          WHERE details->>'simulationRunId' = $1 RETURNING technician_id`, [deletedSimulationId]);
        await c.query(`DELETE FROM devices
          WHERE source = 'simulated' AND details->>'simulationRunId' = $1`, [deletedSimulationId]);
        await c.query(`DELETE FROM users
          WHERE id = ANY($1::text[]) AND role = 'technician' AND password_hash IS NULL
            AND NOT EXISTS (SELECT 1 FROM work_sessions WHERE technician_id = users.id)`,
          [deletedWorks.map((work) => work.technician_id)]);
      }
      const { devices, sessions, tasks, ...data } = s;
      await c.query(`INSERT INTO task (id, name)
        SELECT id, name FROM jsonb_to_recordset($1::jsonb) AS items(id text, name text)
        ON CONFLICT (id) DO NOTHING`, [JSON.stringify(tasks)]);
      await c.query(`INSERT INTO devices (id, source, dev_eui, display_order, details)
        SELECT item->>'id', item->>'source', item->>'devEui', ord, item
        FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS items(item, ord)
        ON CONFLICT (id) DO UPDATE SET source = EXCLUDED.source, dev_eui = EXCLUDED.dev_eui,
          display_order = EXCLUDED.display_order, details = EXCLUDED.details
        WHERE (devices.display_order, devices.details) IS DISTINCT FROM (EXCLUDED.display_order, EXCLUDED.details)`,
        [JSON.stringify(devices)]);
      if (sessions.length) {
        const technicianIds = new Set(sessions.map(item => item.technicianId));
        const technicians = s.technicians.filter(item => technicianIds.has(item.id));
        await c.query(`INSERT INTO users (id, email, name, role)
          SELECT item->>'id', lower(item->>'email'), item->>'name', 'technician'
          FROM jsonb_array_elements($1::jsonb) AS items(item)
          ON CONFLICT (id) DO NOTHING`, [JSON.stringify(technicians)]);
        await c.query(`INSERT INTO work_sessions (id, technician_id, device_id, task_id,
            started_at, expected_end_at, ended_at, planned_latitude, planned_longitude,
            device_associated_at, display_order, details)
          SELECT (item->>'id')::uuid, item->>'technicianId', item->>'deviceId', item->>'task',
            (item->>'startedAt')::timestamptz, (item->>'expectedEndAt')::timestamptz, (item->>'endedAt')::timestamptz,
            (item->'plannedLocation'->>'latitude')::double precision,
            (item->'plannedLocation'->>'longitude')::double precision,
            (item->>'deviceAssociatedAt')::timestamptz, ord, item
          FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS items(item, ord)
          ON CONFLICT (id) DO UPDATE SET device_id = EXCLUDED.device_id, task_id = EXCLUDED.task_id, expected_end_at = EXCLUDED.expected_end_at,
            ended_at = EXCLUDED.ended_at, device_associated_at = EXCLUDED.device_associated_at,
            display_order = EXCLUDED.display_order, details = EXCLUDED.details
          WHERE (work_sessions.display_order, work_sessions.details)
            IS DISTINCT FROM (EXCLUDED.display_order, EXCLUDED.details)`, [JSON.stringify(sessions)]);
      }
      if (unusedDefaults.length)
        await c.query(`DELETE FROM devices AS device
          USING jsonb_array_elements($1::jsonb) AS defaults(item)
          WHERE device.id = item->>'id' AND device.dev_eui IS NULL AND device.details = item
            AND NOT EXISTS (SELECT 1 FROM work_sessions WHERE device_id = device.id)
            AND (device.source = 'simulated' OR NOT EXISTS (SELECT 1 FROM telemetry WHERE device_id = device.id))`,
          [JSON.stringify(unusedDefaults)]);
      await c.query(
        "INSERT INTO guardian_state(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=$1,updated_at=now()",
        [JSON.stringify(data)],
      );
      if (fresh.length)
        await c.query(
          `INSERT INTO telemetry(id, device_id, recorded_at, data)
          SELECT (item->>'id')::uuid, item->>'deviceId', (item->>'timestamp')::timestamptz, item
          FROM jsonb_array_elements($1::jsonb) AS items(item)
          ON CONFLICT DO NOTHING`,
          [JSON.stringify(fresh)],
        );
      await c.query("COMMIT");
      this.savedIds = new Set(s.telemetry.map((t) => t.id));
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
}
