import { deleteEnterpriseSimulation, forceSimulationEvent, recordSimulationAction, recordSimulationObservations, simulationJobForDevice, startEnterpriseSimulation, stopEnterpriseSimulation } from "../simulation/enterpriseSimulation.js";
import { simulationReport } from "../simulation/simulationReport.js";
import { scenarioSchema } from "../domain/contracts.js";

export function registerSimulationRoutes(context) {
  const { app, users, engine, store, change } = context;
  app.post("/api/simulation/start", async (q, r, next) => {
    try {
      let run;
      await change(() => { run = startEnterpriseSimulation(engine, users.get(q).name); });
      r.status(201).json(run);
    } catch (error) { next(error); }
  });
  app.post("/api/simulation/:id/stop", async (q, r, next) => {
    try {
      const { id } = q.params;
      const reports = [];
      await change(async () => {
        stopEnterpriseSimulation(engine, id);
        const events = await store.simulationTelemetry(id);
        const workbook = simulationReport(engine, id, events);
        reports.push({ id, workbook, endedAt: engine.enterpriseSimulation.endedAt });
        deleteEnterpriseSimulation(engine, id);
        engine.lastSimulationReportId = id;
      }, { reports });
      r.set("Cache-Control", "no-store");
      r.attachment(`lora-guardian-simulacao-${id}.xlsx`).send(reports[0].workbook);
    } catch (error) { next(error); }
  });
  app.get("/api/simulation/:id/report", async (q, r, next) => {
    try {
      const report = await store.simulationReport(q.params.id);
      if (!report) return r.status(404).json({ error: "Relatório da simulação indisponível" });
      r.set("Cache-Control", "no-store");
      r.attachment(`lora-guardian-simulacao-${q.params.id}.xlsx`).send(report);
    } catch (error) { next(error); }
  });
  app.post("/api/simulation/:id/observations", async (q, r, next) => {
    try {
      const ids = q.body?.alertIds;
      if (!Array.isArray(ids) || ids.length > 200 || ids.some((id) => typeof id !== "string" || id.length !== 36))
        throw new Error("Lista de incidentes inválida");
      await change(() => recordSimulationObservations(engine, q.params.id, ids));
      r.json({ ok: true });
    } catch (error) { next(error); }
  });
}

export function registerSimulatorRoutes(context) {
  const { app, engine, change } = context;
  app.post("/api/simulator/scenario", async (q, r, next) => {
    try {
      const s = scenarioSchema.parse(q.body);
      await change(() => {
        const targets = s.deviceIds.map((id) =>
          engine.devices.find((d) => d.id === id),
        );
        if (targets.some((d) => !d || d.source !== "simulated"))
          throw new Error("Seleciona apenas dispositivos simulados existentes");
        throw new Error("Cenários antigos desativados; usa eventos FPort 3 no novo simulador");
      });
      r.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/simulator/running", async (q, r, next) => {
    try {
      if (typeof q.body.running !== "boolean")
        throw new Error("running deve ser boolean");
      await change(() => {
        engine.running = q.body.running;
      });
      r.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/settings/contact", async (q, r, next) => {
    try {
      await change(() => engine.setContactMissingMinutes(q.body.minutes));
      r.json({ ok: true });
    } catch (e) { next(e); }
  });
  app.post("/api/simulator/:id/configure", async (q, r, next) => {
    try {
      await change(() => {
        const id = String(q.params.id);
        const context = simulationJobForDevice(engine, id);
        const settings = engine.configureSimulation(id, q.body, context?.runId);
        if (context) recordSimulationAction(context.job, "configure", Date.now(), settings);
      });
      r.json({ ok: true });
    } catch (e) { next(e); }
  });
  app.post("/api/simulator/:id/event", async (q, r, next) => {
    try {
      let event;
      await change(() => { event = forceSimulationEvent(engine, String(q.params.id), q.body); });
      r.status(201).json(event);
    } catch (e) { next(e); }
  });
  app.post("/api/simulator/:id/restart", async (q, r, next) => {
    try {
      await change(() => {
        const id = String(q.params.id);
        const context = simulationJobForDevice(engine, id);
        engine.restartSimulation(id, context?.runId);
        if (context) recordSimulationAction(context.job, "restart", Date.now());
      });
      r.json({ ok: true });
    } catch (e) { next(e); }
  });
  app.post("/api/simulator/:id/confirm", async (q, r, next) => {
    try {
      await change(() => {
        if (
          engine.devices.find((d) => d.id === q.params.id)?.source !==
          "simulated"
        )
          throw new Error(
            "Resposta simulada permitida apenas em dispositivos simulados",
          );
        throw new Error("Resposta Estou bem indisponível no contrato FPort 3");
      });
      r.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/simulator/:id/start", async (q, r, next) => {
    try {
      await change(() => {
        const t = engine.technicians.find((t) => t.deviceId === q.params.id);
        if (
          !t ||
          engine.devices.find((d) => d.id === t.deviceId)?.source !==
            "simulated"
        )
          throw new Error("Escolhe um técnico simulado");
        throw new Error("Sessões do simulador antigo desativadas; usa eventos FPort 3");
      });
      r.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}
