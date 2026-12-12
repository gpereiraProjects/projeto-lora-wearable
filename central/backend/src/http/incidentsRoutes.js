import { closeIncidentSchema } from "../domain/contracts.js";
import { enqueueResetNormal } from "../ttn/ttnDownlink.js";

export function registerIncidentRoutes(context) {
  const { app, engine, users, change } = context;
  app.post("/api/alerts/:id/ack", async (q, r, next) => {
    try {
      await change(() =>
        engine.acknowledge(String(q.params.id), users.get(q).name),
      );
      r.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/alerts/:id/reset-normal", async (q, r, next) => {
    let request;
    const alertId = String(q.params.id);
    try {
      if (users.get(q).role !== "operator") {
        r.status(403).json({ error: "Só o operador pode enviar RESET_NORMAL" });
        return;
      }
      await change(() => {
        request = engine.prepareResetNormal(alertId, users.get(q).name);
      });
      try {
        await enqueueResetNormal(request.deviceId, request.requestId);
        await change(() => engine.setResetNormalStatus(alertId, "queued"));
        r.status(202).json({ ok: true, status: "queued" });
      } catch (e) {
        await change(() => engine.setResetNormalStatus(alertId, "failed", e.message));
        throw e;
      }
    } catch (e) { next(e); }
  });
  app.post("/api/alerts/:id/close", async (q, r, next) => {
    try {
      const { outcome } = closeIncidentSchema.parse(q.body);
      await change(() =>
        engine.close(String(q.params.id), outcome, users.get(q).name),
      );
      r.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}
