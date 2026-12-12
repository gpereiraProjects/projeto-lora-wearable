import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { DroneGps, PostgresGpsRepository } from "../src/drones/droneGps.js";
const url = process.env.POSTGRES_TEST_URL ?? "postgres://guardian:CHANGE_ME_DEV_ONLY@localhost:55432/guardian";
const admin = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
const dbName = "guardian_gps_test_" + randomUUID().replaceAll("-", "");
let pool;
await admin.connect();
try {
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const testUrl = new URL(url); testUrl.pathname = "/" + dbName;
  pool = new pg.Pool({ connectionString: testUrl.toString(), connectionTimeoutMillis: 5000 });
  const repo = new PostgresGpsRepository(pool), gps = new DroneGps(repo);
  await gps.init(); await repo.init(); // Repeatable migration.
  const now = Date.now(), s = { deviceId: "drone-tt-01", bootId: randomUUID(), sequence: 0,
    fix: true, latitude: 40, longitude: -8, altitude: 400, speed: 0,
    satellites: 10, hdop: 1.2, fixAgeMs: 50, timestamp: new Date(now).toISOString() };
  await gps.ingest(s, now);
  // New repository/service: simulate application restart without restoring guardian_state.
  const restarted = new DroneGps(new PostgresGpsRepository(pool)); await restarted.init();
  assert.equal(restarted.snapshot(now + 10000)[0].state, "offline");
  assert.equal((await restarted.ingest(s, now + 11000)).duplicate, true);
  assert.equal(restarted.drone.lastSeen, new Date(now).toISOString());
  await assert.rejects(restarted.ingest({ ...s, latitude: 41 }, now + 12000), { status: 409 });
  // Concurrent writers use the database row lock, even with separate service queues.
  const second = new DroneGps(new PostgresGpsRepository(pool)); await second.init();
  const next = { ...s, sequence: 1 };
  const results = await Promise.all([restarted.ingest(next, now + 2000), second.ingest(next, now + 2000)]);
  assert.deepEqual(results.map(r => r.duplicate).sort(), [false, true]);
  assert.equal(Number((await pool.query("SELECT count(*) FROM drone_gps_telemetry")).rows[0].count), 2);
  // Force a SQL failure after validation: both history and high water mark must roll back.
  await pool.query("ALTER TABLE drone_gps_telemetry ADD CONSTRAINT test_failure CHECK (sequence < 2)");
  await assert.rejects(second.ingest({ ...s, sequence: 2 }, now + 4000));
  assert.equal(Number((await pool.query("SELECT last_sequence FROM drone_gps_sessions")).rows[0].last_sequence), 1);
  await pool.query("ALTER TABLE drone_gps_telemetry DROP CONSTRAINT test_failure");
  const noFix = { ...s, sequence: 2, fix: false, latitude: null, longitude: null, altitude: null, speed: null, hdop: null, fixAgeMs: null };
  await second.ingest(noFix, now + 4000);
  assert.equal(second.snapshot(now + 4000)[0].lastPosition.latitude, 40);
  await repo.prune(now + 8 * 86400000);
  assert.equal(Number((await pool.query("SELECT count(*) FROM drone_gps_telemetry")).rows[0].count), 0);
  // Deduplication survives deletion of historical samples and another restart.
  const afterPrune = new DroneGps(new PostgresGpsRepository(pool)); await afterPrune.init();
  assert.equal((await afterPrune.ingest(noFix, now + 8 * 86400000)).duplicate, true);
  assert.equal(afterPrune.snapshot(now + 8 * 86400000)[0].state, "offline");
  await afterPrune.ingest({ ...noFix, bootId: randomUUID(), sequence: 0, timestamp: null }, now + 8 * 86400000 + 2000);
  await assert.rejects(afterPrune.ingest({ ...noFix, sequence: 3, timestamp: null }, now + 8 * 86400000 + 4000), { status: 409 });
  console.log("PASS GPS PostgreSQL: migração, restauro, concorrência, rollback, retenção e proteção contra replay.");
} finally {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
  await admin.end();
}
