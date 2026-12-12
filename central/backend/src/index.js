import { DroneGps, PostgresGpsRepository, MemoryGpsRepository } from "./drones/droneGps.js";
import { DroneAdapter } from "./drones/drone.js";
import { TelloGateway } from "./drones/telloGateway.js";
import { TelloVideoGateway, monitorTelloVideo } from "./drones/telloVideo.js";
import { readFile } from "node:fs/promises";
import { loadEnvironment, storageConfig, httpConfig, associationConfig, droneConfig, telloConfig, telloVideoConfig } from "./config.js";
import { Engine } from "./domain/engine.js";
import { Store } from "./persistence/store.js";
import { Auth, PostgresAuth } from "./http/auth.js";
import { createApplication } from "./http/app.js";
import { startTtnMqtt } from "./ttn/ttnMqtt.js";
import { tickEnterpriseSimulation } from "./simulation/enterpriseSimulation.js";
import { recoverFinishedSimulations } from "./simulation/simulationReport.js";
loadEnvironment();
const storage = storageConfig(), http = httpConfig();
const store = new Store(storage.memory);
const radius = associationConfig().radiusM;
const engine = new Engine(store.pool ? "postgres" : "memory", radius);
const restored = await store.init();
if (restored) engine.restore(restored);
else if (store.pool) engine.tasks = await store.tasks();
// Optional local demo checkpoint, used to preserve memory state across a development restart.
if (storage.demoRestoreFile) {
  if (!storage.memory) throw new Error("Checkpoint de desenvolvimento permitido apenas em memória");
  engine.restore(JSON.parse(await readFile(storage.demoRestoreFile, "utf8")));
}
const unusedDefaults = engine.seed();
if (store.pool) {
  const legacyIds = new Set(engine.sessions.map(s => s.technicianId));
  const technicians = new Map(engine.technicians.filter(t => legacyIds.has(t.id)).map(t => [t.id, t]));
  for (const account of await store.technicians())
    technicians.set(account.id, { ...technicians.get(account.id), ...account });
  engine.technicians = [...technicians.values()];
}
const recoveredReports = await recoverFinishedSimulations(engine, store);
const auth = store.pool
  ? new PostgresAuth(store.pool)
  : new Auth(engine.technicians.filter((technician) => !technician.simulationRunId), storage.demoPassword);
const drone = new DroneAdapter(droneConfig());
const tello = new TelloGateway(telloConfig());
const telloVideo = new TelloVideoGateway(telloVideoConfig());
const stopVideoMonitor = monitorTelloVideo(tello, telloVideo);
try { await tello.start(); }
catch (error) { console.error("Gateway Tello:", error.message); }
const gps = new DroneGps(store.pool ? new PostgresGpsRepository(store.pool) : new MemoryGpsRepository());
await gps.init();
const runtime = createApplication(engine, store, auth, drone, undefined, gps, tello, telloVideo);
function tick() {
  const now = Date.now();
  const simulation = tickEnterpriseSimulation(engine, now);
  const wearables = engine.tickWearables(now);
  const associations = engine.associateWearables(now);
  const deadlines = engine.checkWorkDeadlines(now);
  return simulation || wearables || associations || deadlines;
}
tick();
await store.save(engine.snapshot(), unusedDefaults, recoveredReports);
const ttnMqtt = startTtnMqtt({ ingest: runtime.ingestTtnUplink, onDiagnostics: runtime.setTtnDiagnostics });
runtime.setMqttDeviceCleanup(ttnMqtt.forgetDevice);
drone.start();
const timer = setInterval(() => {
  void runtime.change(tick).catch(() => {});
}, 3000);
runtime.server.listen(
  http.port,
  http.host,
  () =>
    console.log(
      "LoRa Guardian API: http://localhost:" +
        http.port +
        " (" +
        engine.storage +
        ")",
    ),
);
async function stop() {
  clearInterval(timer);
  stopVideoMonitor();
  try {
    try { await tello.stopVideo(telloVideo); }
    finally { await tello.stop(); }
  } finally {
    ttnMqtt.stop();
    runtime.closeExecution();
    drone.stop();
    await runtime.drain();
    runtime.closeSockets();
    runtime.server.close();
    await store.pool?.end();
    process.exit(0);
  }
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
