import express from "express";
import { createServer } from "node:http";
import { DroneGps } from "../drones/droneGps.js";
import { DroneAdapter } from "../drones/drone.js";
import { WeatherProvider } from "../drones/droneDispatch.js";
import { TelloGateway, mountTelloRoutes } from "../drones/telloGateway.js";
import { TelloVideoGateway } from "../drones/telloVideo.js";
import { httpConfig } from "../config.js";
import { createRealtime } from "./ws.js";
import { userSnapshot } from "./snapshots.js";
import { decodeTtnWearableUplink } from "../ttn/ttnUplink.js";
import { wearableEventSchema } from "../ttn/wearable.js";
import { registerAuthRoutes, registerSessionRoutes } from "./authRoutes.js";
import { registerDroneIngestRoutes, registerDronesRoutes } from "./dronesRoutes.js";
import { registerWorkRoutes, registerAssignmentRoutes, registerTaskRoutes } from "./jobsRoutes.js";
import { registerAccountRoutes } from "./accountsRoutes.js";
import { registerSimulationRoutes, registerSimulatorRoutes } from "./simulationRoutes.js";
import { registerDeviceRoutes } from "./devicesRoutes.js";
import { registerIncidentRoutes } from "./incidentsRoutes.js";

export { userSnapshot } from "./snapshots.js";
export function createApplication(engine, store, auth, drone = new DroneAdapter(), weather = new WeatherProvider(), gps = new DroneGps(), tello = new TelloGateway(), telloVideo = new TelloVideoGateway()) {
  const app = express();
  app.use(express.json({ limit: "64kb" }));
  const { origins } = httpConfig();
  app.use((q, r, next) => {
    if (q.headers.origin && !origins.includes(q.headers.origin)) {
      r.status(403).json({ error: "Origem não autorizada" });
      return;
    }
    next();
  });
  const server = createServer(app);
  let queue = Promise.resolve();
  let ttnDiagnostics = null;
  let forgetMqttDevice = () => {};
  const snapshotForUser = u => ({
    ...userSnapshot(engine.snapshot(), u),
    ...(u.role === "operator" ? { gpsDrones: gps.snapshot(), ttnDiagnostics } : { gpsDrones: [] }),
  });
  const realtime = createRealtime({ server, auth, origins, snapshotForUser, getDiagnostics: () => ttnDiagnostics });
  const { wss, publish } = realtime;
  function change(fn, { reports = [], persistSnapshot = true } = {}) {
    const result = queue.then(async () => {
      const before = structuredClone(engine.snapshot());
      try {
        if (await fn() === false) return;
        if (persistSnapshot) await store.save(engine.snapshot(), [], reports);
      } catch (e) {
        engine.restore(before);
        throw e;
      }
      publish();
    });
    queue = result.catch((e) => console.error("Operação falhou:", e.message));
    return result;
  }
  async function ingestTtnUplink(envelope) {
    let event;
    try {
      event = wearableEventSchema.parse(decodeTtnWearableUplink(envelope));
    } catch (error) {
      throw Object.assign(error, { ttnReason: "invalid-payload" });
    }
    const eventMetadata = { event_type: event.event_type, event_id: event.event_id };
    let accepted;
    try {
      await change(() => {
        const device = engine.devices.find((item) => item.source === "real" && !item.archived && item.devEui === event.devEui);
        if (!device) throw Object.assign(new Error("DevEUI não associado a um wearable real"), { ttnReason: "unknown-device" });
        accepted = engine.ingestWearable({ ...event, deviceId: device.id });
        return accepted;
      });
    } catch (error) {
      // O evento já é válido, mesmo que a identidade/persistência falhe depois.
      throw Object.assign(error, eventMetadata);
    }
    return { ok: true, duplicate: !accepted, ...eventMetadata };
  }
  const users = new WeakMap();
  const context = { app, engine, store, auth, drone, weather, gps, users, change, publish,
    snapshotForUser, forgetMqttDevice: deletion => forgetMqttDevice(deletion) };
  registerAuthRoutes(context);
  app.get("/api/health", (_q, r) =>
    r.json({ status: "ok", storage: engine.storage }),
  );
  registerDroneIngestRoutes(context);
  app.use("/api", (q, r, next) => {
    const u = auth.resolve(q.headers.cookie);
    if (!u) {
      r.status(401).json({ error: "Inicia sessão" });
      return;
    }
    users.set(q, u);
    next();
  });
  registerSessionRoutes(context);
  mountTelloRoutes(app, tello, q => users.get(q), telloVideo);
  registerWorkRoutes(context);
  app.use("/api", (q, r, next) => {
    if (users.get(q)?.role !== "operator") {
      r.status(403).json({ error: "Acesso reservado ao operador" });
      return;
    }
    next();
  });
  registerAssignmentRoutes(context);
  registerAccountRoutes(context);
  registerSimulationRoutes(context);
  registerTaskRoutes(context);
  Object.assign(context, registerDronesRoutes(context));
  registerDeviceRoutes(context);
  registerSimulatorRoutes(context);
  registerIncidentRoutes(context);
  app.use("/api", (_q, r) => r.status(404).json({ error: "Rota da API indisponível" }));
  app.use((e, _q, r, _n) =>
    r
      .status(e.status ?? (e.message.includes("Conflito") ? 409 : 400))
      .json({ error: e.message }),
  );
  let previousGpsState = gps.snapshot()[0].state;
  const gpsTimer = setInterval(() => {
    const state = gps.snapshot()[0].state;
    if (state !== previousGpsState) { previousGpsState = state; publish(); }
  }, 1000);
  gpsTimer.unref();
  const retentionTimer = setInterval(() => {
    void gps.repository.prune().catch(e => console.error("Retenção GPS:", e.message));
  }, 3600000);
  retentionTimer.unref();
  return {
    closeExecution: () => context.missionExecution.close(),
    app,
    server,
    wss,
    change,
    ingestTtnUplink,
    setMqttDeviceCleanup: (cleanup) => { forgetMqttDevice = cleanup; },
    setTtnDiagnostics: (diagnostics) => {
      ttnDiagnostics = diagnostics;
      publish("ttn-diagnostics");
    },
    publish,
    drain: () => Promise.all([queue, gps.queue]),
    closeSockets: () => {
      clearInterval(gpsTimer);
      clearInterval(retentionTimer);
      realtime.close();
    },
  };
}
