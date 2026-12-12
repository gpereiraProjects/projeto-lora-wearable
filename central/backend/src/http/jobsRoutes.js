import { startSessionSchema, sessionActionSchema, assignDeviceSchema, createTaskSchema } from "../domain/contracts.js";
import { technicianWork } from "./snapshots.js";

export function registerWorkRoutes(context) {
  const { app, users, auth, engine, change } = context;
  app.post("/api/work/start", async (q, r, next) => {
    try {
      const u = users.get(q);
      if (!u.technicianId) {
        r.status(403).json({ error: "Apenas o técnico inicia o seu trabalho" });
        return;
      }
      const data = startSessionSchema.parse(q.body);
      if (engine.storage === "postgres" && !data.plannedLocation) {
        r.status(400).json({ error: "Indica a latitude e a longitude do local de trabalho" });
        return;
      }
      let work;
      await change(() => {
        if (!auth.resolve(q.headers.cookie)) throw Object.assign(new Error("Sessão revogada."), { status: 401 });
        work = engine.startSession(u.technicianId, data);
        engine.tickWearables();
      });
      r.json({ id: work.id, work: technicianWork(work) });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/work/:id/action", async (q, r, next) => {
    try {
      const u = users.get(q);
      if (!u.technicianId) {
        r.status(403).json({ error: "Apenas o técnico altera o seu trabalho" });
        return;
      }
      const data = sessionActionSchema.parse(q.body);
      let work;
      await change(() => {
        if (!auth.resolve(q.headers.cookie)) throw Object.assign(new Error("Sessão revogada."), { status: 401 });
        const now = Date.now();
        engine.checkWorkDeadlines(now);
        work = engine.updateSession(u.technicianId, String(q.params.id), data, now);
        engine.tickWearables();
      });
      r.json({ ok: true, work: technicianWork(work) });
    } catch (e) {
      next(e);
    }
  });
}

export function registerAssignmentRoutes(context) {
  const { app, users, engine, change } = context;
  app.post("/api/work/:id/assign-wearable", async (q, r, next) => {
    try {
      const { deviceId } = assignDeviceSchema.parse(q.body);
      if (!deviceId) return r.status(400).json({ error: "Seleciona um wearable candidato." });
      await change(() => engine.assignAmbiguousWearable(q.params.id, deviceId, users.get(q).name));
      r.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });
}

export function registerTaskRoutes(context) {
  const { app, engine, change } = context;
  app.post("/api/tasks", async (q, r, next) => {
    try {
      const { name } = createTaskSchema.parse(q.body);
      let task;
      await change(() => { task = engine.addTask(name); });
      r.status(201).json(task);
    } catch (error) {
      if (error.code === "23505" && error.constraint === "task_name_unique") {
        r.status(409).json({ error: "Já existe um tipo de trabalho com esse nome" });
        return;
      }
      next(error);
    }
  });
}
