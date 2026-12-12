import { DroneGps, GPS_DEVICE_ID } from "../drones/droneGps.js";
import { DroneAdapter, MissionManager, mountDroneRoutes } from "../drones/drone.js";
import { WeatherProvider, mountDispatchRoutes } from "../drones/droneDispatch.js";
import { MissionExecution, mountExecutionRoutes } from "../drones/missionExecution.js";
import { TelloGateway, mountTelloRoutes } from "../drones/telloGateway.js";
import { TelloVideoGateway } from "../drones/telloVideo.js";
import express from "express";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { ZodError } from "zod";
import {
  deviceInputSchema,
  bindDeviceSchema,
  bindTtnDeviceSchema,
  assignDeviceSchema,
  scenarioSchema,
  createTaskSchema,
  createTechnicianSchema,
  startSessionSchema,
  sessionActionSchema,
  loginSchema,
  closeIncidentSchema,
} from "../domain/contracts.js";
import { enqueueResetNormal } from "../ttn/ttnDownlink.js";
import { decodeTtnWearableUplink } from "../ttn/ttnUplink.js";
import { wearableEventSchema } from "../ttn/wearable.js";
import {
  deleteEnterpriseSimulation, forceSimulationEvent, recordSimulationAction, recordSimulationObservations, simulationJobForDevice,
  simulationStatus, startEnterpriseSimulation, stopEnterpriseSimulation,
} from "../simulation/enterpriseSimulation.js";
import { simulationReport } from "../simulation/simulationReport.js";
import { technicianDeletion } from "./deleteTechnician.js";
import { deviceDeletion } from "./deleteDevice.js";

function technicianWork({ associationCandidates: _operatorCandidates, ...work }) {
  return work;
}

export function userSnapshot(s, u) {
  const { seenEventKeys: _internalEventKeys, enterpriseSimulation, lastSimulationReportId, ...visible } = s;
  if (u.role === "operator") return {
    ...visible,
    enterpriseSimulation: simulationStatus(enterpriseSimulation),
    lastSimulationReportId,
    devices: s.devices.filter((d) => !d.archived)
      .map(({ associationHeartbeat: _heartbeat, associationAvailableAt: _availableAt, ...d }) => d),
  };
  const sessions = s.sessions.filter((x) => x.technicianId === u.technicianId),
    active = sessions.find((x) => !x.endedAt),
    technicians = s.technicians.filter((t) => t.id === u.technicianId).map(t =>
      s.storage === "postgres" || active?.plannedLocation
        ? { ...t, deviceId: active?.deviceId ?? null, assignedAt: active?.deviceAssociatedAt ?? active?.startedAt ?? null }
        : t),
    ids = new Set(technicians.map((t) => t.deviceId).filter(Boolean));
  const since = Date.parse(
    technicians[0]?.assignedAt ?? "1970-01-01T00:00:00.000Z",
  );
  const sessionIds = new Set(sessions.map((x) => x.id));
  const after = (at) => !!at && Date.parse(at) >= since;
  const safeTelemetry = (t) =>
    t.gps && !after(t.gps.capturedAt) ? { ...t, gps: undefined } : t;
  const devices = s.devices
    .filter((d) => ids.has(d.id))
    .map(({ associationHeartbeat: _heartbeat, associationAvailableAt: _availableAt, ...d }) => ({
      ...d,
      latest:
        d.latest && after(d.latest.timestamp) ? safeTelemetry(d.latest) : null,
      lastSeen: after(d.lastSeen) ? d.lastSeen : null,
      gpsReport: after(d.gpsReport?.received_at ?? d.gpsReport?.capturedAt) ? d.gpsReport : null,
      lastGpsFix: after(d.lastGpsFix?.received_at ?? d.lastGpsFix?.capturedAt) ? d.lastGpsFix : null,
    }));
  const alerts = s.alerts.filter((a) =>
    a.sessionId
      ? sessionIds.has(a.sessionId)
      : ids.has(a.deviceId) && after(a.createdAt),
  );
  const alertIds = new Set(alerts.map((a) => a.id));
  return {
    ...visible,
    technicians,
    devices,
    telemetry: s.telemetry
      .filter((t) => ids.has(t.deviceId) && after(t.timestamp))
      .map(safeTelemetry),
    alerts,
    sessions: sessions.map(technicianWork),
    deviceRequests: s.deviceRequests.filter((r) => alertIds.has(r.incidentId)),
  };
}
export function createApplication(engine, store, auth, drone = new DroneAdapter(), weather = new WeatherProvider(), gps = new DroneGps(), tello = new TelloGateway(), telloVideo = new TelloVideoGateway()) {
  const app = express();
  app.use(express.json({ limit: "64kb" }));
  const origins = (
    process.env.WEB_ORIGINS ?? "http://localhost:5173,http://127.0.0.1:5173"
  ).split(",");
  app.use((q, r, next) => {
    if (q.headers.origin && !origins.includes(q.headers.origin)) {
      r.status(403).json({ error: "Origem não autorizada" });
      return;
    }
    next();
  });
  const server = createServer(app),
    wss = new WebSocketServer({ noServer: true });
  let queue = Promise.resolve();
  const sockets = new Map();
  let ttnDiagnostics = null;
  let forgetMqttDevice = () => {};
  const snapshotForUser = u => ({
    ...userSnapshot(engine.snapshot(), u),
    ...(u.role === "operator" ? { gpsDrones: gps.snapshot(), ttnDiagnostics } : { gpsDrones: [] }),
  });
  function publish(type = "snapshot") {
    for (const [c, meta] of sockets) {
      const u = auth.resolve(meta.cookie);
      if (!u) {
        c.close(auth.revokedIds.has(meta.userId) ? 4001 : 1008, "Sessão expirada ou revogada");
        continue;
      }
      if (c.readyState === WebSocket.OPEN && (type !== "ttn-diagnostics" || u.role === "operator"))
        c.send(
          JSON.stringify({
            type,
            data: type === "ttn-diagnostics" ? ttnDiagnostics : snapshotForUser(u),
          }),
        );
    }
  }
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
  server.on("upgrade", (q, socket, head) => {
    if (
      q.url !== "/ws" ||
      !auth.resolve(q.headers.cookie) ||
      (q.headers.origin && !origins.includes(q.headers.origin))
    ) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(q, socket, head, (c) => {
      sockets.set(c, { cookie: q.headers.cookie, userId: auth.resolve(q.headers.cookie)?.id });
      c.on("close", () => sockets.delete(c));
      const u = auth.resolve(q.headers.cookie);
      c.send(
        JSON.stringify({
          type: "snapshot",
          data: snapshotForUser(u),
        }),
      );
    });
  });
  const failures = new Map();
  app.post("/api/auth/login", async (q, r) => {
    const ip = q.ip ?? "local",
      now = Date.now(),
      f = failures.get(ip);
    if (f && f.until > now && f.count >= 10) {
      r.status(429).json({
        error: "Demasiadas tentativas. Tenta novamente mais tarde.",
      });
      return;
    }
    const data = loginSchema.safeParse(q.body);
    let login;
    try {
      if (data.success) login = await auth.login(data.data.email, data.data.password);
    } catch {
      r.status(503).json({ error: "Autenticação temporariamente indisponível" });
      return;
    }
    if (!login) {
      const latest = failures.get(ip);
      failures.set(ip, {
        count: latest && latest.until > now ? latest.count + 1 : 1,
        until: now + 15 * 60000,
      });
      r.status(401).json({ error: "Credenciais inválidas" });
      return;
    }
    failures.delete(ip);
    r.setHeader(
      "Set-Cookie",
      "guardian_session=" +
        login.token +
        "; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800" +
        (process.env.COOKIE_SECURE === "true" ? "; Secure" : ""),
    );
    r.json(login.user);
  });
  app.post("/api/auth/logout", (q, r) => {
    auth.logout(q.headers.cookie);
    publish();
    r.setHeader(
      "Set-Cookie",
      "guardian_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    );
    r.json({ ok: true });
  });
  app.get("/api/health", (_q, r) =>
    r.json({ status: "ok", storage: engine.storage }),
  );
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
  const users = new WeakMap();
  app.use("/api", (q, r, next) => {
    const u = auth.resolve(q.headers.cookie);
    if (!u) {
      r.status(401).json({ error: "Inicia sessão" });
      return;
    }
    users.set(q, u);
    next();
  });
  app.get("/api/auth/me", (q, r) => r.json(users.get(q)));
  app.get("/api/state", (q, r) =>
    r.json(snapshotForUser(users.get(q))),
  );
  mountTelloRoutes(app, tello, q => users.get(q), telloVideo);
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
  app.use("/api", (q, r, next) => {
    if (users.get(q)?.role !== "operator") {
      r.status(403).json({ error: "Acesso reservado ao operador" });
      return;
    }
    next();
  });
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
        if (missionExecution.locked && deletion.alertIds.includes(missionExecution.current?.incidentId))
          throw Object.assign(new Error("Termina a execução do drone associada ao técnico antes de o apagar."), { status: 409 });
        await store.save(engine.snapshot(), [], [], deletion);
        auth.revokeTechnician(id);
        for (const [missionId, mission] of droneMissions.missions) if (deletion.alertIds.includes(mission.incidentId)) droneMissions.missions.delete(missionId);
        if (deletion.alertIds.includes(missionExecution.current?.incidentId)) missionExecution.current = null;
      }, { persistSnapshot: false });
      r.json({ ok: true, removed: deletion.summary, state: snapshotForUser(users.get(q)) });
    } catch (error) {
      if (error.status) return next(error);
      console.error("Eliminação do técnico falhou:", error.message);
      r.status(503).json({ error: "Não foi possível apagar o técnico. Nenhuma alteração foi guardada. Tenta novamente." });
    }
  });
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
  app.get("/api/gps-drones", (_q, r) => r.json(gps.snapshot()));
  const droneMissions = new MissionManager(drone);
  const executionEnabled = process.env.DRONE_EXECUTION_ENABLED === 'true' && engine.storage === 'memory';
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
    closeExecution: () => missionExecution.close(),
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
      for (const c of sockets.keys()) c.close();
      wss.close();
    },
  };
}
