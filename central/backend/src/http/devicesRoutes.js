import { deviceInputSchema, bindDeviceSchema, bindTtnDeviceSchema, assignDeviceSchema } from "../domain/contracts.js";
import { deviceDeletion } from "./deleteDevice.js";

export function registerDeviceRoutes(context) {
  const { app, users, engine, store, change, snapshotForUser, missionExecution, droneMissions, beforeDroneApproval, forgetMqttDevice } = context;
  app.delete("/api/devices/:id", async (q, r, next) => {
    try {
      let deletion;
      await change(async () => {
        deletion = deviceDeletion(engine, String(q.params.id));
        if (missionExecution.locked && (deletion.alertIds.includes(missionExecution.current?.incidentId) ||
            droneMissions.missions.get(missionExecution.current?.missionId)?.deviceId === deletion.id))
          throw Object.assign(new Error("Termina a execução do drone associada ao wearable antes de o eliminar."), { status: 409 });
        await store.save(engine.snapshot(), [], [], deletion);
        for (const [id, mission] of droneMissions.missions) {
          if (deletion.removedAlertIds.includes(mission.incidentId)) droneMissions.missions.delete(id);
          else if (mission.deviceId === deletion.id) mission.deviceId = null;
        }
        if (deletion.removedAlertIds.includes(missionExecution.current?.incidentId)) missionExecution.current = null;
        beforeDroneApproval.forgetAlerts(deletion.removedAlertIds);
        forgetMqttDevice(deletion);
      }, { persistSnapshot: false });
      r.json({ ok: true, removed: deletion.summary, state: snapshotForUser(users.get(q)) });
    } catch (error) {
      if (error.status) return next(error);
      console.error("Eliminação do wearable falhou:", error.message);
      r.status(503).json({ error: "Não foi possível eliminar o wearable. Nenhuma alteração foi guardada. Tenta novamente." });
    }
  });
  app.post("/api/devices", async (q, r, next) => {
    try {
      const input = deviceInputSchema.parse(q.body);
      await change(() => {
        engine.registerDevice(input, users.get(q).name);
      });
      r.status(201).json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/devices/:id/identity", async (q, r, next) => {
    try {
      const { devEui, ttnDeviceId } = bindDeviceSchema.parse(q.body);
      await change(() => {
        engine.bindDevice(String(q.params.id), devEui, users.get(q).name);
        if (ttnDeviceId) engine.bindTtnDevice(String(q.params.id), ttnDeviceId);
      });
      r.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/devices/:id/ttn", async (q, r, next) => {
    try {
      const { ttnDeviceId } = bindTtnDeviceSchema.parse(q.body);
      await change(() => engine.bindTtnDevice(String(q.params.id), ttnDeviceId));
      r.json({ ok: true });
    } catch (e) { next(e); }
  });
  app.post("/api/technicians/:id/device", async (q, r, next) => {
    try {
      if (engine.storage === "postgres") {
        r.status(409).json({ error: "A associação de wearables a trabalhos é feita por proximidade GPS" });
        return;
      }
      const { deviceId } = assignDeviceSchema.parse(q.body);
      await change(() => engine.assignDevice(String(q.params.id), deviceId));
      r.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}
