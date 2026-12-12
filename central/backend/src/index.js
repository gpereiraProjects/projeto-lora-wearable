import { DroneGps, PostgresGpsRepository, MemoryGpsRepository } from "./drones/droneGps.js";
import { DroneAdapter } from "./drones/drone.js";
import { TelloGateway } from "./drones/telloGateway.js";
import { TelloVideoGateway, monitorTelloVideo } from "./drones/telloVideo.js";
import { readFile } from "node:fs/promises";
import "dotenv/config";
import { Engine } from "./domain/engine.js";
import { Store } from "./persistence/store.js";
import { Auth, PostgresAuth } from "./http/auth.js";
import { createApplication } from "./http/app.js";
import { startTtnMqtt } from "./ttn/ttnMqtt.js";
import { tickEnterpriseSimulation } from "./simulation/enterpriseSimulation.js";
import { recoverFinishedSimulations } from "./simulation/simulationReport.js";
const store = new Store(process.env.STORAGE === "memory");
const radius = Number(process.env.WEARABLE_ASSOCIATION_RADIUS_M ?? 50);
if (!Number.isFinite(radius) || radius <= 0 || radius > 1000)
  throw new Error("WEARABLE_ASSOCIATION_RADIUS_M deve ser superior a 0 e até 1000 metros");
const engine = new Engine(store.pool ? "postgres" : "memory", radius);
const restored = await store.init();
if (restored) engine.restore(restored);
else if (store.pool) engine.tasks = await store.tasks();
// Optional local demo checkpoint, used to preserve memory state across a development restart.
if (process.env.GUARDIAN_DEMO_RESTORE_FILE) {
  if (process.env.STORAGE !== "memory") throw new Error("Checkpoint de desenvolvimento permitido apenas em memória");
  engine.restore(JSON.parse(await readFile(process.env.GUARDIAN_DEMO_RESTORE_FILE, "utf8")));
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
  : new Auth(engine.technicians.filter((technician) => !technician.simulationRunId), process.env.DEMO_PASSWORD ?? "CHANGE_ME_DEV_ONLY");
const drone = new DroneAdapter({ enabled: process.env.DRONE_ENABLED === "true", endpoint: process.env.DRONE_ENDPOINT ?? "tcp://127.0.0.1:5760", systemId: Number(process.env.DRONE_SYSTEM_ID ?? 1), componentId: Number(process.env.DRONE_COMPONENT_ID ?? 1) });
const tello = new TelloGateway({ enabled: process.env.TELLO_ENABLED === "true", flightEnabled: process.env.TELLO_FLIGHT_ENABLED === "true", localAddress: process.env.TELLO_BIND, host: process.env.TELLO_HOST ?? "192.168.10.1", relayToken: process.env.TELLO_RELAY_TOKEN ?? "", routerMode: process.env.TELLO_ROUTER_MODE === "true", localCommandPort: Number(process.env.TELLO_LOCAL_PORT ?? 9000), keepaliveCommand: process.env.TELLO_KEEPALIVE_COMMAND, movementStepCm: Number(process.env.TELLO_MOVE_STEP_CM ?? 30) });
const telloVideo = new TelloVideoGateway({ enabled: process.env.TELLO_VIDEO_ENABLED === "true", ffmpegPath: process.env.TELLO_FFMPEG ?? "ffmpeg", port: Number(process.env.TELLO_VIDEO_PORT ?? 11111) });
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
  Number(process.env.PORT ?? 3001),
  process.env.HOST ?? "127.0.0.1",
  () =>
    console.log(
      "LoRa Guardian API: http://localhost:" +
        (process.env.PORT ?? 3001) +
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
