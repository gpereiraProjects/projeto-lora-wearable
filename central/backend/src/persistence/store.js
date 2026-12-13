import { storageConfig } from "../config.js";
import pg from "pg";
import { readFile } from "node:fs/promises";

const workSchema = new URL("../../migrations/002-users-work.sql", import.meta.url);
const taskCatalog = new URL("../../migrations/003-task-catalog.sql", import.meta.url);
const dockerDatabaseUrl = DEFAULTS.databaseUrl;

export function configuredDockerDatabase() {
  try {
    const url = storageConfig().databaseUrl;
    const { host, port, database } = new pg.Client({ connectionString: url }).connectionParameters;
    return ["localhost", "127.0.0.1", "::1"].includes(host) && port === 55432 && database === "guardian";
  } catch {
    return false;
  }
}

export class Store {
  pool;
  reports = new Map();
  constructor(memory) {
    this.pool = memory
      ? null
      : new pg.Pool({
          connectionString: storageConfig().dockerOverride && !configuredDockerDatabase()
            ? storageConfig({ POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD }).databaseUrl
            : storageConfig().databaseUrl,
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
    await this.pool.query(`CREATE TABLE IF NOT EXISTS simulation_reports (
      run_id text PRIMARY KEY, ended_at timestamptz NOT NULL, workbook bytea NOT NULL
    )`);
    const { rows: [snapshot] } = await this.pool.query(`SELECT
        (SELECT data FROM guardian_state WHERE id = 1) AS data,
        (SELECT COALESCE(jsonb_agg(details ORDER BY display_order), '[]') FROM devices) AS devices,
        (SELECT COALESCE(jsonb_agg(details ORDER BY display_order), '[]') FROM work_sessions) AS sessions`);
    // Older snapshots contain the devices and sessions until the first successful save.
    const { data, devices, sessions } = snapshot;
    if (!data && !devices.length && !sessions.length) return null;
    const merge = (legacy, rows) => {
      if (!legacy) return rows;
      const ids = new Set(legacy.map((row) => row.id));
      return [...legacy, ...rows.filter((row) => row.simulationRunId && !ids.has(row.id))];
    };
    return { ...data, tasks: await this.tasks(), devices: merge(data?.devices, devices), sessions: merge(data?.sessions, sessions) };
  }
  async tasks() {
    const { rows } = await this.pool.query('SELECT id, name FROM task ORDER BY id COLLATE "C"');
    return rows;
  }
  async technicians() {
    const { rows } = await this.pool.query("SELECT id, name, email FROM users WHERE role = 'technician' ORDER BY name, id");
    return rows;
  }

  async simulationReport(id) {
    if (!this.pool) return this.reports.get(id);
    const { rows: [report] } = await this.pool.query("SELECT workbook FROM simulation_reports WHERE run_id = $1", [id]);
    return report?.workbook;
  }

  async simulationTelemetry(runId) {
    if (!this.pool) return [];
    const { rows } = await this.pool.query(`SELECT telemetry.data FROM telemetry
      JOIN devices ON devices.id = telemetry.device_id
      WHERE devices.source = 'simulated' AND devices.details->>'simulationRunId' = $1
      ORDER BY telemetry.recorded_at`, [runId]);
    return rows.map(({ data }) => data);
  }

  savedIds = new Set();
  async save(s, unusedDefaults = [], reports = [], deletion = null) {
    if (!this.pool) {
      for (const id of deletion?.runIds ?? []) this.reports.delete(id);
      for (const { id, workbook } of reports) this.reports.set(id, workbook);
      return;
    }
    const c = await this.pool.connect();
    const fresh = s.telemetry.filter((t) => !this.savedIds.has(t.id));
    try {
      await c.query("BEGIN");
      if (deletion?.kind === "device") {
        const { rows } = await c.query("SELECT id FROM devices WHERE id = $1 FOR UPDATE", [deletion.id]);
        if (!rows.length) throw Object.assign(new Error("Wearable inexistente."), { status: 404 });
        const removed = await c.query("DELETE FROM telemetry WHERE device_id = $1", [deletion.id]);
        deletion.summary.telemetry = removed.rowCount;
        await c.query(`UPDATE work_sessions SET device_id = NULL, device_associated_at = NULL,
          details = (details - 'associationPosition' - 'endPosition') || '{"deviceId":null,"deviceAssociatedAt":null}'::jsonb
          WHERE device_id = $1`, [deletion.id]);
        await c.query("DELETE FROM devices WHERE id = $1", [deletion.id]);
        await c.query("DELETE FROM simulation_reports WHERE run_id = ANY($1::text[])", [deletion.runIds]);
      } else if (deletion) {
        const { rows } = await c.query("SELECT id FROM users WHERE id = $1 AND role = 'technician' FOR UPDATE", [deletion.id]);
        if (!rows.length) throw Object.assign(new Error("Técnico inexistente."), { status: 404 });
        const removed = await c.query(`DELETE FROM telemetry AS t WHERE t.data->>'technicianId' = $1
          OR EXISTS (SELECT 1 FROM work_sessions AS w WHERE w.technician_id = $1 AND
            (t.data->>'sessionId' = w.id::text OR (t.device_id = w.device_id AND
             t.recorded_at >= COALESCE(w.device_associated_at, w.started_at) AND t.recorded_at <= COALESCE(w.ended_at, now()))))
          OR EXISTS (SELECT 1 FROM jsonb_array_elements($2::jsonb) AS periods(p)
            WHERE t.device_id = p->>'deviceId' AND t.recorded_at BETWEEN (p->>'start')::timestamptz AND (p->>'end')::timestamptz)`,
          [deletion.id, JSON.stringify(deletion.intervals ?? [])]);
        deletion.summary.telemetry = removed.rowCount;
        await c.query("DELETE FROM work_sessions WHERE technician_id = $1", [deletion.id]);
        await c.query("DELETE FROM users WHERE id = $1 AND role = 'technician'", [deletion.id]);
        await c.query("DELETE FROM simulation_reports WHERE run_id = ANY($1::text[])", [deletion.runIds]);
      }
      for (const { id, endedAt, workbook } of reports) {
        await c.query(`INSERT INTO simulation_reports (run_id, ended_at, workbook)
          VALUES ($1, $2, $3) ON CONFLICT (run_id) DO NOTHING`, [id, new Date(endedAt), workbook]);
        await c.query(`DELETE FROM telemetry USING devices
          WHERE telemetry.device_id = devices.id AND devices.source = 'simulated'
            AND devices.details->>'simulationRunId' = $1`, [id]);
        await c.query(`DELETE FROM work_sessions WHERE details->>'simulationRunId' = $1`, [id]);
        await c.query(`DELETE FROM devices
          WHERE source = 'simulated' AND details->>'simulationRunId' = $1`, [id]);
        await c.query(`DELETE FROM users
          WHERE starts_with(id, 'SIM-' || $1 || '-T') AND starts_with(email, 'sim-' || $1 || '-')
            AND email LIKE '%@guardian.invalid' AND role = 'technician' AND password_hash IS NULL
            AND NOT EXISTS (SELECT 1 FROM work_sessions WHERE technician_id = users.id)`,
          [id]);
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
