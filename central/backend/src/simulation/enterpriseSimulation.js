import { randomUUID } from "node:crypto";
import { HEARTBEAT_MS } from "../ttn/wearable.js";

const minute = 60_000;
const firstNames = [
  "Ana", "Beatriz", "Carolina", "Catarina", "Cláudia", "Francisca", "Inês", "Leonor", "Marta", "Sofia",
  "Afonso", "André", "Diogo", "Francisco", "Gonçalo", "João", "Luís", "Miguel", "Pedro", "Rui",
];
const surnames = [
  "Almeida", "Alves", "Carvalho", "Costa", "Dias", "Fernandes", "Ferreira", "Gomes", "Lopes", "Martins",
  "Mendes", "Moreira", "Nunes", "Oliveira", "Pereira", "Pinto", "Rodrigues", "Santos", "Silva", "Sousa",
];
// Inland reference points leave room to vary the coordinates around each town.
const locations = [
  ["Vila Real", 41.30, -7.74], ["Chaves", 41.74, -7.47], ["Valpaços", 41.61, -7.31],
  ["Mirandela", 41.49, -7.19], ["Macedo de Cavaleiros", 41.54, -6.96], ["Bragança", 41.80, -6.76],
  ["Lamego", 41.10, -7.81], ["Amarante", 41.27, -8.08], ["Guimarães", 41.44, -8.29],
  ["Fafe", 41.45, -8.17], ["Ponte de Lima", 41.77, -8.58], ["Vieira do Minho", 41.63, -8.14],
  ["Viseu", 40.66, -7.91], ["Mangualde", 40.61, -7.77], ["Gouveia", 40.49, -7.59],
  ["Guarda", 40.54, -7.27], ["Seia", 40.42, -7.70], ["Covilhã", 40.28, -7.50],
  ["Tondela", 40.51, -8.08], ["Castelo Branco", 39.82, -7.49], ["Fundão", 40.14, -7.50],
  ["Sertã", 39.80, -8.09], ["Miranda do Corvo", 40.09, -8.33], ["Ansião", 39.91, -8.43],
  ["Tomar", 39.60, -8.41], ["Torres Novas", 39.48, -8.54], ["Rio Maior", 39.34, -8.94],
  ["Cadaval", 39.25, -9.10], ["Almeirim", 39.21, -8.62], ["Ponte de Sor", 39.25, -8.01],
  ["Portalegre", 39.29, -7.43], ["Estremoz", 38.84, -7.59], ["Évora", 38.57, -7.91],
  ["Montemor-o-Novo", 38.65, -8.21], ["Viana do Alentejo", 38.33, -8.00], ["Cuba", 38.17, -7.89],
  ["Beja", 38.02, -7.87], ["Aljustrel", 37.88, -8.17], ["Castro Verde", 37.70, -8.09],
  ["Ourique", 37.65, -8.23], ["Monchique", 37.32, -8.56], ["São Brás de Alportel", 37.15, -7.89],
];
export const simulationScenarios = [
  { id: "fall", label: "Apenas queda", chance: 15 },
  { id: "cardiac", label: "Apenas irregularidade cardíaca", chance: 10 },
  { id: "both", label: "Queda e irregularidade cardíaca", chance: 5 },
  { id: "packet-loss", label: "Perda de pacote", chance: 10 },
  { id: "disconnection", label: "Desconexão total", chance: 5 },
  { id: "normal", label: "Funcionamento normal", chance: 55 },
];

function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

export function drawScenario(random) {
  let draw = randomInt(random, 1, 100);
  return simulationScenarios.find(({ chance }) => (draw -= chance) <= 0).id;
}

function eventTime(scenario, duration, contactMinutes, now, random) {
  if (scenario === "normal") return null;
  if (scenario === "packet-loss") {
    // Choose a heartbeat that still has a following slot before this job ends.
    const lastSlot = Math.ceil(duration * minute / HEARTBEAT_MS) - 1;
    return now + randomInt(random, 1, lastSlot - 1) * HEARTBEAT_MS;
  }
  const latestMinute = scenario === "disconnection" ? Math.max(1, duration - contactMinutes - 1) : duration - 1;
  return now + randomInt(random, 1, latestMinute) * minute;
}

export function simulationStatus(run) {
  return run && {
    id: run.id,
    startedAt: new Date(run.startedAt).toISOString(),
    endedAt: run.endedAt === null ? null : new Date(run.endedAt).toISOString(),
    jobs: run.jobs.length,
  };
}

function simulationError(message, status) {
  return Object.assign(new Error(message), { status });
}

export function startEnterpriseSimulation(engine, operator, now = Date.now(), random = Math.random) {
  if (engine.enterpriseSimulation?.endedAt === null)
    throw simulationError("Já existe uma simulação em curso", 409);
  if (!engine.tasks.length) throw simulationError("Regista um tipo de trabalho antes de iniciar a simulação", 400);

  const id = randomUUID();
  const count = randomInt(random, 50, 200);
  const names = firstNames.flatMap((first) => surnames.map((last) => first + " " + last));
  const run = { id, startedAt: now, endedAt: null, jobs: [] };
  engine.enterpriseSimulation = run;
  for (let i = 1; i <= count; i++) {
    const name = names.splice(randomInt(random, 0, names.length - 1), 1)[0];
    const [site, lat, lon] = locations[randomInt(random, 0, locations.length - 1)];
    const position = {
      latitude: Number((lat + (random() - 0.5) * 0.02).toFixed(6)),
      longitude: Number((lon + (random() - 0.5) * 0.02).toFixed(6)),
    };
    const duration = randomInt(random, 15, 90);
    const task = engine.tasks[randomInt(random, 0, engine.tasks.length - 1)];
    const scenario = drawScenario(random);
    const device = engine.registerDevice({
      id: `SIM-${id}-${i}`, name: `Wearable de ${name}`, source: "simulated",
    }, operator, now);
    Object.assign(device.simulation, position);
    device.simulationRunId = id;
    const technician = {
      id: `SIM-${id}-T${i}`, email: `sim-${id}-${i}@guardian.invalid`,
      name, deviceId: device.id, simulationRunId: id,
    };
    engine.technicians.push(technician);
    const work = engine.startSession(technician.id, {
      operationId: randomUUID(), task: task.id, site, plannedLocation: position,
      deviceSource: "simulated", durationMinutes: duration,
    }, now);
    work.simulationRunId = id;
    engine.associateDeviceWithWork(work, device, { ...position, gps_age_s: 0, received_at: work.startedAt }, now,
      "Wearable atribuído ao trabalho simulado: " + device.id);
    run.jobs.push({
      workId: work.id, deviceId: device.id, scenario,
      eventAt: eventTime(scenario, duration, engine.contactMissingMinutes, now, random),
      nextHeartbeatAt: now, heartbeats: 0, omitted: 0, suspended: 0,
    });
  }
  tickEnterpriseSimulation(engine, now);
  return simulationStatus(run);
}

function finishJob(engine, job, work, device, at, result) {
  engine.updateSession(work.technicianId, work.id, {
    operationId: randomUUID(), expectedVersion: work.version, action: "finish",
  }, at);
  work.events.at(-1).detail = result === "completed" ? "Trabalho simulado concluído" : "Trabalho interrompido no fim do ensaio";
  device.simulationEndedAt = work.endedAt;
  job.result = result;
}

export function simulationJobForDevice(engine, deviceId) {
  const device = engine.devices.find((item) => item.id === deviceId);
  if (!device || device.source !== "simulated" || device.archived)
    throw simulationError("Escolhe um dispositivo simulado", 400);
  if (!device.simulationRunId) return null;
  const run = engine.enterpriseSimulation;
  const job = run?.id === device.simulationRunId && run.endedAt === null
    ? run.jobs.find((item) => item.deviceId === deviceId) : null;
  if (!job) throw simulationError("O ensaio deste dispositivo já terminou", 409);
  return { runId: run.id, job };
}

export function forceSimulationEvent(engine, deviceId, input, now = Date.now()) {
  const context = simulationJobForDevice(engine, deviceId);
  const event = engine.simulateEvent(deviceId, input, now, context?.runId);
  if (!context) return event;

  const { job } = context;
  recordSimulationAction(job, event.event_type, now, {
    fall_detected: event.fall_detected,
    cardiac_change_detected: event.cardiac_change_detected,
  });
  if (event.event_type === "heartbeat") {
    job.forcedHeartbeats = (job.forcedHeartbeats ?? 0) + 1;
    if (job.contactWarningAt != null)
      job.contactWarningDelayMs ??= job.contactWarningAt - job.lastHeartbeatAt;
    job.lastHeartbeatAt = now;
  } else if (event.event_type === "manual_sos" || event.event_type === "automatic_alarm") {
    (job.forcedIncidents ??= []).push({
      alertId: engine.alerts[0].id,
      executedAt: now,
    });
  }
  return event;
}

export function recordSimulationAction(job, type, at, settings) {
  (job.manualActions ??= []).push({ type, at, settings });
}

export function tickEnterpriseSimulation(engine, now = Date.now()) {
  const run = engine.enterpriseSimulation;
  if (!run || run.endedAt !== null) return false;
  const works = new Map(engine.sessions.filter((work) => work.simulationRunId === run.id).map((work) => [work.id, work]));
  const devices = new Map(engine.devices.filter((device) => device.simulationRunId === run.id).map((device) => [device.id, device]));
  let changed = false;
  for (const job of run.jobs) {
    if (job.result) continue;
    const work = works.get(job.workId);
    const device = devices.get(job.deviceId);
    const deadline = Date.parse(work.expectedEndAt);
    const pendingEvent = () => job.eventAt != null && job.executedAt == null && !job.skippedAlarm ? job.eventAt : Infinity;
    let due = Math.min(job.nextHeartbeatAt, pendingEvent());
    while (due <= now && due < deadline) {
      if (due === pendingEvent()) {
        const automaticAlarm = job.scenario !== "packet-loss" && job.scenario !== "disconnection";
        const fallDetected = job.scenario !== "cardiac" && device.simulation?.accelerometerAvailable !== false;
        const cardiacDetected = job.scenario !== "fall" && device.simulation?.bpm_valid !== false;
        if (automaticAlarm && (device.simulatedEmergencyActive || device.simulation?.paused || (!fallDetected && !cardiacDetected))) {
          job.skippedAlarm = true;
          job.skippedAlarmReason = device.simulatedEmergencyActive ? "emergency" : device.simulation?.paused ? "paused" : "sensor";
        } else {
          job.executedAt = now;
        }
        if (automaticAlarm && !job.skippedAlarm) {
          engine.simulateEvent(device.id, {
            event_type: "automatic_alarm",
            fall_detected: fallDetected,
            cardiac_change_detected: cardiacDetected,
          }, due, run.id);
          job.alertId = engine.alerts[0].id;
        }
      }
      if (due === job.nextHeartbeatAt) {
        job.nextHeartbeatAt += HEARTBEAT_MS;
        if (device.simulatedEmergencyActive) job.suspended++;
        else if ((job.scenario === "packet-loss" && due === job.eventAt) ||
            (job.scenario === "disconnection" && job.executedAt != null)) job.omitted++;
        else if (device.simulation?.paused) job.pausedHeartbeats = (job.pausedHeartbeats ?? 0) + 1;
        else {
          engine.simulateEvent(device.id, { event_type: "heartbeat" }, due, run.id);
          job.heartbeats++;
          job.lastHeartbeatAt = Math.max(job.lastHeartbeatAt ?? due, due);
        }
      }
      changed = true;
      due = Math.min(job.nextHeartbeatAt, pendingEvent());
    }
    if (((job.scenario === "disconnection" && job.executedAt != null) || device.simulation?.paused) && job.contactWarningAt == null &&
        job.lastHeartbeatAt != null && now < deadline && now - job.lastHeartbeatAt > engine.contactMissingMinutes * minute) {
      job.contactWarningAt = now;
      job.contactWarningDelayMs = now - job.lastHeartbeatAt;
      changed = true;
    }
    if (now >= deadline) {
      finishJob(engine, job, work, device, deadline, "completed");
      changed = true;
    }
  }
  return changed;
}

export function stopEnterpriseSimulation(engine, id, now = Date.now()) {
  const run = engine.enterpriseSimulation;
  if (!run || run.id !== id) throw simulationError("Simulação inexistente", 404);
  if (run.endedAt === null) {
    tickEnterpriseSimulation(engine, now);
    for (const job of run.jobs.filter((item) => !item.result)) {
      const work = engine.sessions.find((session) => session.id === job.workId);
      const device = engine.devices.find((item) => item.id === job.deviceId);
      finishJob(engine, job, work, device, now, "interrupted");
    }
    run.endedAt = now;
  }
  return simulationStatus(run);
}

export function deleteEnterpriseSimulation(engine, id) {
  const run = engine.enterpriseSimulation;
  if (run?.id !== id || run.endedAt === null)
    throw simulationError("Simulação terminada inexistente", 404);

  purgeSimulationRecords(engine, id);
}

export function simulationRecords(engine, id) {
  const deviceIds = new Set(engine.devices.filter((device) =>
    device.source === "simulated" && device.simulationRunId === id,
  ).map((device) => device.id));
  const workIds = new Set(engine.sessions.filter((work) => work.simulationRunId === id).map((work) => work.id));
  const alertIds = new Set(engine.alerts.filter((alert) =>
    alert.simulationRunId === id || deviceIds.has(alert.deviceId) || workIds.has(alert.sessionId),
  ).map((alert) => alert.id));
  return { deviceIds, workIds, alertIds };
}

export function purgeSimulationRecords(engine, id) {
  const { deviceIds, workIds, alertIds } = simulationRecords(engine, id);
  engine.deviceRequests = engine.deviceRequests.filter((request) =>
    !deviceIds.has(request.deviceId) && !alertIds.has(request.incidentId),
  );
  engine.alerts = engine.alerts.filter((alert) => !alertIds.has(alert.id));
  engine.telemetry = engine.telemetry.filter((event) => !deviceIds.has(event.deviceId));
  engine.seenEventKeys = engine.seenEventKeys.filter((key) => {
    const [source, deviceId] = key.split(":");
    return source !== "simulated" || !deviceIds.has(deviceId);
  });
  engine.sessions = engine.sessions.filter((work) => !workIds.has(work.id));
  engine.devices = engine.devices.filter((device) => !deviceIds.has(device.id));
  engine.technicians = engine.technicians.filter((technician) =>
    technician.simulationRunId !== id && !(technician.id.startsWith(`SIM-${id}-T`) &&
      technician.email?.startsWith(`sim-${id}-`) && technician.email.endsWith("@guardian.invalid")));
  if (engine.enterpriseSimulation?.id === id) engine.enterpriseSimulation = null;
}

export function recordSimulationObservations(engine, id, alertIds, now = Date.now()) {
  const run = engine.enterpriseSimulation;
  if (!run || run.id !== id || run.endedAt !== null) return false;
  const ids = new Set(alertIds);
  let changed = false;
  for (const incident of run.jobs.flatMap((job) => [job, ...(job.forcedIncidents ?? [])])) {
    if (incident.observedAt != null || !ids.has(incident.alertId)) continue;
    incident.observedAt = Math.max(now, incident.executedAt);
    changed = true;
  }
  return changed;
}
