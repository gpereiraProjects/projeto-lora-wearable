import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { Store } from "../src/store.js";
import { Engine } from "../src/engine.js";
import { telemetrySchema } from "../src/domain/contracts.js";
const adminUrl =
  process.env.POSTGRES_TEST_URL ??
  "postgres://guardian:CHANGE_ME_DEV_ONLY@localhost:55432/guardian";
const admin = new pg.Client({
  connectionString: adminUrl,
  connectionTimeoutMillis: 5000,
});
const dbName = "guardian_test_" + randomUUID().replaceAll("-", "");
if (!/^guardian_test_[a-f0-9]{32}$/.test(dbName))
  throw new Error("Nome de teste inválido");
await admin.connect();
let first, second;
try {
  await admin.query('CREATE DATABASE "' + dbName + '"');
  const testUrl = new URL(adminUrl);
  testUrl.pathname = "/" + dbName;
  process.env.DATABASE_URL = testUrl.toString();
  first = new Store(false);
  assert.equal(await first.init(), null);
  const e = new Engine("postgres");
  e.seed();
  const technician = e.technicians[0];
  e.bindDevice(technician.deviceId, "0102030405060708", "Teste PostgreSQL");
  e.startSession(technician.id, {
    operationId: randomUUID(),
    task: "height",
    site: "Ensaio de persistência",
    responsibleId: "R-1",
    durationMinutes: 60,
  });
  e.ingest(
    telemetrySchema.parse({
      id: randomUUID(),
      deviceId: technician.deviceId,
      timestamp: new Date().toISOString(),
      rssi: -80,
      fall: true,
      gps: {
        fix: true,
        latitude: 38.72,
        longitude: -9.14,
        capturedAt: new Date().toISOString(),
      },
    }),
  );
  e.confirm(technician.deviceId);
  e.ingest(
    telemetrySchema.parse({
      id: randomUUID(),
      deviceId: technician.deviceId,
      timestamp: new Date().toISOString(),
      rssi: -80,
      gps: { fix: false, capturedAt: new Date().toISOString() },
    }),
  );
  e.tick();
  await first.save(e.snapshot());
  second = new Store(false);
  const saved = await second.init();
  assert.deepEqual(saved, e.snapshot());
  assert.equal(
    Number(
      (await second.pool.query("SELECT count(*) AS count FROM telemetry"))
        .rows[0].count,
    ),
    e.telemetry.length,
  );
  const restored = new Engine("postgres");
  restored.restore(saved);
  assert.equal(restored.alerts[0].status, "responded");
  assert.equal(restored.sessions[0].site, "Ensaio de persistência");
  assert.equal(
    restored.devices.find((d) => d.id === technician.deviceId)?.lastGpsFix
      ?.latitude,
    38.72,
  );
  assert.equal(
    restored.devices.find((d) => d.id === technician.deviceId)?.gpsReport?.fix,
    false,
  );
  assert.equal(restored.alerts[0].location?.source, "device");
  console.log(
    "PASS PostgreSQL: sessões, incidentes, respostas e arquivo de telemetria recuperados numa nova ligação.",
  );
} finally {
  await first?.pool?.end();
  await second?.pool?.end();
  await admin.query('DROP DATABASE IF EXISTS "' + dbName + '"');
  await admin.end();
}
