import { deleteEnterpriseSimulation, purgeSimulationRecords, simulationRecords, simulationScenarios } from "./enterpriseSimulation.js";
import { writeWorkbook } from "./xlsx.js";

const iso = (at) => at == null ? null : new Date(at).toISOString();
const seconds = (ms) => Math.round(ms) / 1000;
const minutes = (ms) => Math.round(ms / 600) / 100;
const count = (items, condition) => items.filter(condition).length;
const sum = (items, key) => items.reduce((total, item) => total + (item[key] ?? 0), 0);
const lastContactDelay = (job) => job.contactWarningAt == null ? null
  : seconds(job.contactWarningDelayMs ?? (job.contactWarningAt - job.lastHeartbeatAt));
const observationDelay = (job) => job.observedAt == null ? null : seconds(job.observedAt - job.executedAt);

function percentile(values, fraction) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  if (fraction === 0.5 && ordered.length % 2 === 0)
    return (ordered[ordered.length / 2 - 1] + ordered[ordered.length / 2]) / 2;
  return ordered[Math.ceil(ordered.length * fraction) - 1];
}

function historySheets(engine, id, persistedEvents) {
  const { deviceIds, workIds, alertIds } = simulationRecords(engine, id);
  const devices = engine.devices.filter((device) => deviceIds.has(device.id));
  const works = engine.sessions.filter((work) => workIds.has(work.id));
  const alerts = engine.alerts.filter((alert) => alertIds.has(alert.id));
  const events = [...new Map([...persistedEvents, ...engine.telemetry.filter((event) =>
    event.source === "simulated" && deviceIds.has(event.deviceId),
  )].map((event) => [event.id, event])).values()]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const timeline = [
    { name: "Telemetria", widths: [51, 31, 27, 14, 14, 14, 14, 16, 16, 31], filter: true, rows: [
      ["Wearable", "Receção (UTC)", "Evento", "ID do evento", "GPS válido", "ECG válido", "BPM médio", "Latitude", "Longitude", "Hora GPS (UTC)"],
      ...events.map((event) => [event.deviceId, event.received_at ?? event.timestamp, event.event_type, event.event_id,
        event.gps_valid ? "Sim" : "Não", event.bpm_valid ? "Sim" : "Não", event.bpm_mean, event.latitude, event.longitude, event.event_time_utc]),
    ] },
    { name: "Histórico de incidentes", widths: [40, 51, 28, 31, 31, 26, 70, 31, 64], filter: true, rows: [
      ["ID do incidente", "Wearable", "Tipo", "Receção (UTC)", "Fecho (UTC)", "Estado", "Resultado", "Ação (UTC)", "Detalhe"],
      ...alerts.flatMap((alert) => (alert.events?.length ? alert.events : [{}]).map((event) =>
        [alert.id, alert.deviceId, alert.kind, alert.createdAt, alert.resolvedAt, alert.status, alert.outcome, event.at, event.detail])),
    ] },
  ];
  return { devices, works, timeline };
}

export function simulationReport(engine, id, persistedEvents = []) {
  const run = engine.enterpriseSimulation;
  if (!run || run.id !== id || run.endedAt === null)
    throw Object.assign(new Error("Relatório indisponível para esta simulação"), { status: 404 });
  const { jobs } = run;
  const forcedIncidents = jobs.flatMap((job) => job.forcedIncidents ?? []);
  const incidents = [...jobs.filter((job) => job.alertId), ...forcedIncidents];
  const delays = incidents.map(observationDelay).filter((value) => value != null);
  const forcedDelays = forcedIncidents.map(observationDelay).filter((value) => value != null);
  const warnings = jobs.map(lastContactDelay).filter((value) => value != null);
  const workById = new Map(engine.sessions.map((work) => [work.id, work]));
  const techById = new Map(engine.technicians.map((tech) => [tech.id, tech.name]));
  const taskNames = new Map(engine.tasks.map((task) => [task.id, task.name]));
  const labels = new Map(simulationScenarios.map((scenario) => [scenario.id, scenario.label]));
  const { timeline } = historySheets(engine, id, persistedEvents);

  return writeWorkbook([
    { name: "Resumo", widths: [51, 47], rows: [
      ["Métrica", "Valor"],
      ["ID da simulação", run.id],
      ["Início (UTC)", iso(run.startedAt)],
      ["Fim (UTC)", iso(run.endedAt)],
      ["Duração do ensaio (min)", minutes(run.endedAt - run.startedAt)],
      ["Trabalhos criados", jobs.length],
      ["Pico de trabalhos em simultâneo", jobs.length],
      ["Trabalhos concluídos", count(jobs, (job) => job.result === "completed")],
      ["Trabalhos interrompidos", count(jobs, (job) => job.result === "interrupted")],
      ["Cenários agendados por executar", count(jobs, (job) => job.eventAt != null && job.executedAt == null && !job.skippedAlarm)],
      ["Alarmes agendados com emergência já ativa", count(jobs, (job) => job.skippedAlarm && (!job.skippedAlarmReason || job.skippedAlarmReason === "emergency"))],
      ["Alarmes agendados com ligação interrompida", count(jobs, (job) => job.skippedAlarmReason === "paused")],
      ["Alarmes agendados sem sensor disponível", count(jobs, (job) => job.skippedAlarmReason === "sensor")],
      [],
      ["Cenário", "Trabalhos sorteados"],
      ...simulationScenarios.map(({ id: scenario, label }) => [label, count(jobs, (job) => job.scenario === scenario)]),
    ] },
    { name: "Comunicação", widths: [59, 22], rows: [
      ["Métrica", "Valor"],
      ["Slots de heartbeat decorridos", sum(jobs, "heartbeats") + sum(jobs, "omitted") + sum(jobs, "suspended") + sum(jobs, "pausedHeartbeats")],
      ["Heartbeats periódicos processados", sum(jobs, "heartbeats")],
      ["Heartbeats enviados pelo operador", sum(jobs, "forcedHeartbeats")],
      ["Heartbeats suspensos pelo operador", sum(jobs, "pausedHeartbeats")],
      ["Heartbeats omitidos por perda de pacote", sum(jobs.filter((job) => job.scenario === "packet-loss"), "omitted")],
      ["Heartbeats omitidos por desconexão", sum(jobs.filter((job) => job.scenario === "disconnection"), "omitted")],
      ["Heartbeats suspensos por emergência", sum(jobs, "suspended")],
      ["Desconexões executadas", count(jobs, (job) => job.scenario === "disconnection" && job.executedAt != null)],
      ["Avisos de contacto em falta detetados", warnings.length],
      ["Mediana do tempo sem contacto até ao aviso (s)", percentile(warnings, 0.5)],
      ["P95 do tempo sem contacto até ao aviso (s)", percentile(warnings, 0.95)],
    ] },
    { name: "Incidentes", widths: [46, 16, 16, 24, 20, 20], filter: true, rows: [
      ["Causa", "Agendados", "Gerados", "Confirmação da interface", "Mediana (s)", "P95 (s)"],
      ...simulationScenarios.slice(0, 3).map(({ id: scenario, label }) => {
        const assigned = jobs.filter((job) => job.scenario === scenario);
        const observations = assigned.map(observationDelay).filter((value) => value != null);
        return [label, assigned.length, count(assigned, (job) => job.alertId), observations.length,
          percentile(observations, 0.5), percentile(observations, 0.95)];
      }),
      ["Forçados pelo operador", 0, forcedIncidents.length, forcedDelays.length,
        percentile(forcedDelays, 0.5), percentile(forcedDelays, 0.95)],
      ["Total", count(jobs, (job) => ["fall", "cardiac", "both"].includes(job.scenario)), incidents.length, delays.length,
        percentile(delays, 0.5), percentile(delays, 0.95)],
    ] },
    { name: "Trabalhos", widths: [38, 24, 25, 25, 15, 15, 31, 31, 18, 18, 36, 18, 31, 31, 15, 15, 15, 21, 36, 31, 16, 22], filter: true, rows: [
      ["ID do trabalho", "Técnico fictício", "Tipo de trabalho", "Local", "Latitude", "Longitude",
        "Início (UTC)", "Fim (UTC)", "Duração prevista (min)", "Duração efetiva (min)", "Cenário atribuído", "Estado final",
        "Evento agendado (UTC)", "Evento executado (UTC)", "Heartbeats processados", "Omitidos", "Suspensos",
        "Aviso de contacto (s)", "ID do incidente agendado", "Receção na interface (UTC)", "Latência (s)", "Incidentes forçados"],
      ...jobs.map((job) => {
        const work = workById.get(job.workId);
        return [job.workId, techById.get(work.technicianId), taskNames.get(work.task), work.site,
          work.plannedLocation.latitude, work.plannedLocation.longitude, work.startedAt, work.endedAt,
          minutes(Date.parse(work.expectedEndAt) - Date.parse(work.startedAt)), minutes(Date.parse(work.endedAt) - run.startedAt),
          labels.get(job.scenario), job.result === "completed" ? "Concluído" : "Interrompido", iso(job.eventAt), iso(job.executedAt),
          job.heartbeats, job.omitted, job.suspended, lastContactDelay(job), job.alertId, iso(job.observedAt), observationDelay(job),
          job.forcedIncidents?.length ?? 0];
      }),
    ] },
    { name: "Ações do operador", widths: [51, 31, 23, 99], filter: true, rows: [
      ["Wearable", "Data (UTC)", "Ação", "Configuração ou causas"],
      ...jobs.flatMap((job) => (job.manualActions ?? []).map((action) =>
        [job.deviceId, iso(action.at), action.type, action.settings == null ? null : JSON.stringify(action.settings)])),
    ] },
    ...timeline,
  ]);
}

export async function recoverFinishedSimulations(engine, store, now = Date.now()) {
  const runs = new Set(
    [...engine.devices.filter((device) => device.source === "simulated"), ...engine.sessions, ...engine.alerts, ...engine.technicians]
      .map((record) => record.simulationRunId).filter(Boolean),
  );
  const current = engine.enterpriseSimulation;
  if (current?.endedAt != null) runs.add(current.id);
  if (current?.endedAt === null) runs.delete(current.id);

  const reports = [];
  for (const id of runs) {
    const events = await store.simulationTelemetry(id);
    const { devices, works, timeline } = historySheets(engine, id, events);
    const technicians = new Map(engine.technicians.map((tech) => [tech.id, tech.name]));
    const workbook = current?.id === id && current.jobs.every((job) => works.some((work) => work.id === job.workId))
      ? simulationReport(engine, id, events)
      : writeWorkbook([
          { name: "Resumo", widths: [29, 88], rows: [
            ["Métrica", "Valor"], ["ID da simulação", id], ["Recuperação (UTC)", iso(now)],
            ["Dados disponíveis", "Dados conservados pela central. As métricas do ensaio original podem estar incompletas."],
          ] },
          { name: "Trabalhos", widths: [38, 24, 25, 31, 31, 51], filter: true, rows: [
            ["ID do trabalho", "Técnico fictício", "Local", "Início (UTC)", "Fim (UTC)", "Wearable"],
            ...works.map((work) => [work.id, technicians.get(work.technicianId), work.site, work.startedAt, work.endedAt, work.deviceId]),
          ] },
          { name: "Wearables", widths: [51, 34, 31], filter: true, rows: [
            ["ID do wearable", "Nome", "Último contacto (UTC)"],
            ...devices.map((device) => [device.id, device.name, device.lastSeen]),
          ] },
          ...timeline,
        ]);
    reports.push({ id, workbook, endedAt: current?.id === id ? current.endedAt : now });
    if (current?.id === id) deleteEnterpriseSimulation(engine, id);
    else purgeSimulationRecords(engine, id);
  }
  const latest = reports.at(-1);
  if (latest) engine.lastSimulationReportId = latest.id;
  return reports;
}
