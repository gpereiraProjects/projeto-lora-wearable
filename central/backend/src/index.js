import { DroneGps, PostgresGpsRepository, MemoryGpsRepository } from "./droneGps.js";
import { DroneAdapter } from "./drone.js";
import { readFile } from "node:fs/promises";
import "dotenv/config";
import { Engine } from "./engine.js";
import { Store } from "./store.js";
import { Auth } from "./auth.js";
import { createApplication } from "./app.js";
import { startTtnMqtt } from "./ttnMqtt.js";
const store = new Store(process.env.STORAGE === "memory");
const engine = new Engine(store.pool ? "postgres" : "memory");
const restored = await store.init();
if (restored) engine.restore(restored);
// Optional local demo checkpoint, used to preserve memory state across a development restart.
if (process.env.GUARDIAN_DEMO_RESTORE_FILE) {
  if (process.env.STORAGE !== "memory") throw new Error("Checkpoint de desenvolvimento permitido apenas em memória");
  engine.restore(JSON.parse(await readFile(process.env.GUARDIAN_DEMO_RESTORE_FILE, "utf8")));
}
engine.seed();
const password = process.env.DEMO_PASSWORD ?? "CHANGE_ME_DEV_ONLY";
if (!process.env.DEMO_PASSWORD)
  console.log(
    "Contas locais de demonstração ativas; consultar README. Não publicar com estas credenciais.",
  );
const auth = new Auth(engine.technicians, password);
const drone = new DroneAdapter({ enabled: process.env.DRONE_ENABLED === "true", endpoint: process.env.DRONE_ENDPOINT ?? "tcp://127.0.0.1:5760", systemId: Number(process.env.DRONE_SYSTEM_ID ?? 1), componentId: Number(process.env.DRONE_COMPONENT_ID ?? 1) });
const gps = new DroneGps(store.pool ? new PostgresGpsRepository(store.pool) : new MemoryGpsRepository());
await gps.init();
const runtime = createApplication(engine, store, auth, drone, undefined, gps);
const ttnMqtt = startTtnMqtt({ ingest: runtime.ingestTtnUplink });
drone.start();
await runtime.change(() => engine.tickWearables());
const timer = setInterval(() => {
  void runtime.change(() => engine.tickWearables()).catch(() => {});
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
  ttnMqtt.stop();
  runtime.closeExecution();
  drone.stop();
  clearInterval(timer);
  await runtime.drain();
  runtime.closeSockets();
  runtime.server.close();
  await store.pool?.end();
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
