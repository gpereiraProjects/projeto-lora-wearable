import pg from "pg";
export class Store {
  pool;
  constructor(memory) {
    this.pool = memory
      ? null
      : new pg.Pool({
          connectionString:
            process.env.DATABASE_URL ??
            "postgres://guardian:CHANGE_ME_DEV_ONLY@localhost:55432/guardian",
          connectionTimeoutMillis: 5000,
        });
  }
  async init() {
    if (!this.pool) return null;
    await this.pool.query(
      "CREATE TABLE IF NOT EXISTS guardian_state (id integer PRIMARY KEY CHECK (id=1), data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE IF NOT EXISTS telemetry (id uuid PRIMARY KEY, device_id text NOT NULL, recorded_at timestamptz NOT NULL, data jsonb NOT NULL); CREATE INDEX IF NOT EXISTS telemetry_device_time ON telemetry(device_id, recorded_at DESC)",
    );
    return (
      (await this.pool.query("SELECT data FROM guardian_state WHERE id=1"))
        .rows[0]?.data ?? null
    );
  }
  savedIds = new Set();
  async save(s) {
    if (!this.pool) return;
    const c = await this.pool.connect();
    const fresh = s.telemetry.filter((t) => !this.savedIds.has(t.id));
    try {
      await c.query("BEGIN");
      await c.query(
        "INSERT INTO guardian_state(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=$1,updated_at=now()",
        [JSON.stringify(s)],
      );
      for (const t of fresh)
        await c.query(
          "INSERT INTO telemetry VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
          [t.id, t.deviceId, t.timestamp, JSON.stringify(t)],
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
