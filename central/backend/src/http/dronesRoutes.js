import { GPS_DEVICE_ID } from "../drones/droneGps.js";
import { MissionManager, mountDroneRoutes } from "../drones/drone.js";
import { mountDispatchRoutes } from "../drones/droneDispatch.js";
import { MissionExecution, mountExecutionRoutes } from "../drones/missionExecution.js";
import { runtimeFlags } from "../config.js";

export function registerDroneIngestRoutes(context) {
  const { app, gps, publish } = context;
  // Device authentication is independent of browser sessions and flight commands.
  app.post(`/api/ingest/drones/${GPS_DEVICE_ID}/gps`, async (q, r) => {
    try {
      gps.authenticate(q.get("authorization"));
      const result = await gps.ingest(q.body);
      if (!result.duplicate) publish();
      r.status(result.duplicate ? 200 : 202).json({ ok: true, duplicate: result.duplicate, receivedAt: result.drone.lastSeen });
    } catch (e) {
      const status = e.status ?? (e.name === "ZodError" ? 422 : 503);
      if (status === 429) r.set("Retry-After", "2");
      if (status === 503) console.error("Ingestão GPS indisponível:", e.message);
      r.status(status).json({ error: status === 503 ? "Ingestão GPS indisponível" : e.message });
    }
  });
}

export function registerDronesRoutes(context) {
  const { app, engine, drone, weather, gps, users, change } = context;
  app.get("/api/gps-drones", (_q, r) => r.json(gps.snapshot()));
  const droneMissions = new MissionManager(drone);
  const executionEnabled = runtimeFlags().droneExecutionEnabled && engine.storage === 'memory';
  const beforeDroneApproval = mountDispatchRoutes(app, { engine, drone, missions: droneMissions, weather, user: q => users.get(q), change, executionEnabled });
  mountDroneRoutes(app, drone, droneMissions, q => users.get(q), beforeDroneApproval);
  const missionExecution = new MissionExecution({ drone, missions: droneMissions, revalidate: beforeDroneApproval, enabled: executionEnabled,
    history: () => engine.alerts.flatMap(a=>a.droneExecutions??[]).sort((a,b)=>b.startedAt-a.startedAt),
    onUpdate: record => change(()=>{
      const alert=engine.alerts.find(a=>a.id===record.incidentId);
      if(!alert)throw new Error('Alerta da missão não encontrado');
      const records=alert.droneExecutions??=[];
      const index=records.findIndex(e=>e.id===record.id);
      if(index<0)records.push(record);else records[index]=record;
      alert.droneExecutions=records.slice(-20);
    }),
  });
  mountExecutionRoutes(app, missionExecution, q => users.get(q));
  return { droneMissions, missionExecution, beforeDroneApproval };
}
