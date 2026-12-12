import { createTechnicianSchema } from "../domain/contracts.js";
import { technicianDeletion } from "./deleteTechnician.js";

export function registerAccountRoutes(context) {
  const { app, users, auth, engine, store, change, snapshotForUser } = context;
  app.post("/api/technicians", async (q, r, next) => {
    const input = createTechnicianSchema.safeParse(q.body);
    if (!input.success) return r.status(400).json({ error: input.error.issues[0].message });
    try {
      let technician;
      await change(async () => {
        const { name, email, password } = input.data;
        const legacy = engine.technicians.find((item) => item.email?.toLowerCase() === email && !item.simulationRunId);
        const account = await auth.createAccount({ name, email, password, role: "technician" }, legacy?.id);
        technician = { id: account.id, email: account.email, name: account.name };
        const existing = engine.technicians.find((item) => item.id === technician.id);
        if (existing) Object.assign(existing, technician);
        else engine.technicians.push(technician);
      }, { persistSnapshot: false }); // The account is persisted in users and loaded from it on restart.
      r.status(201).json(technician);
    } catch (error) {
      if (error.status === 409) return next(error);
      r.status(503).json({ error: "Não foi possível criar a conta. Tenta novamente." });
    }
  });
  app.delete("/api/technicians/:id", async (q, r, next) => {
    try {
      let deletion;
      await change(async () => {
        const id = String(q.params.id);
        deletion = technicianDeletion(engine, id);
        if (context.missionExecution.locked && deletion.alertIds.includes(context.missionExecution.current?.incidentId))
          throw Object.assign(new Error("Termina a execução do drone associada ao técnico antes de o apagar."), { status: 409 });
        await store.save(engine.snapshot(), [], [], deletion);
        auth.revokeTechnician(id);
        for (const [missionId, mission] of context.droneMissions.missions) if (deletion.alertIds.includes(mission.incidentId)) context.droneMissions.missions.delete(missionId);
        if (deletion.alertIds.includes(context.missionExecution.current?.incidentId)) context.missionExecution.current = null;
      }, { persistSnapshot: false });
      r.json({ ok: true, removed: deletion.summary, state: snapshotForUser(users.get(q)) });
    } catch (error) {
      if (error.status) return next(error);
      console.error("Eliminação do técnico falhou:", error.message);
      r.status(503).json({ error: "Não foi possível apagar o técnico. Nenhuma alteração foi guardada. Tenta novamente." });
    }
  });
}
