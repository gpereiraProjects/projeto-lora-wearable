import { randomUUID } from "node:crypto";
import {
  profiles,
  taskLabels,
  selectPosition,
  deviceInputSchema,
  devEuiSchema,
} from "./domain/contracts.js";
import { HEARTBEAT_MS, eventKey, eventUuid, simulationConfigSchema, simulationEventSchema, wearableEventSchema } from "./wearable.js";
import { closestAssignments } from "./associationMatching.js";

const ASSOCIATION_SETTLE_MS = 15000;
const ASSOCIATION_MAX_GPS_AGE_MS = 60000;
const EARTH_RADIUS_M = 6371000;
const HEARTBEAT_MINUTES = HEARTBEAT_MS / 60_000;
const DEFAULT_CONTACT_MISSING_MINUTES = 11;
const MAX_CONTACT_MISSING_MINUTES = 1440;
const demoTechnicianNames = ["Ana Silva", "João Costa", "Maria Santos", "Pedro Ferreira", "Inês Almeida", "Miguel Sousa"];

function isDefaultSimulatedDevice(device) {
  const suffix = /^GUARDIAN-00([2-6])$/.exec(device.id);
  return device.source === "simulated" && suffix &&
    device.name === "Dispositivo simulado " + (Number(suffix[1]) - 1) &&
    !Object.hasOwn(device, "identityHistory") && !device.simulationRunId;
}

function distanceMetres(a, b) {
  const rad = Math.PI / 180;
  const lat = Math.sin((b.latitude - a.latitude) * rad / 2);
  const lon = Math.sin((b.longitude - a.longitude) * rad / 2);
  const h = lat * lat + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * lon * lon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, h)));
}

const simulationPlaces = [
  [38.7223, -9.1393], [41.1579, -8.6291], [40.2033, -8.4103],
  [37.0194, -7.9304], [38.5714, -7.9135], [41.5454, -8.4265],
];
const defaultSimulation = (index) => ({
  latitude: simulationPlaces[index % simulationPlaces.length][0],
  longitude: simulationPlaces[index % simulationPlaces.length][1],
  gps_valid: true,
  bpm_valid: true,
  bpm_mean: 72 + (index % simulationPlaces.length) * 3,
  bpm_reference: 75,
  utc_valid: true,
  paused: false,
  accelerometerAvailable: true,
});
export class Engine {
  storage;
  devices = [];
  telemetry = [];
  alerts = [];
  running = true;
  technicians = [];
  techniciansInitialized = false;
  tasks = Object.entries(taskLabels).sort(([a], [b]) => a.localeCompare(b)).map(([id, name]) => ({ id, name }));
  sessions = [];
  deviceRequests = [];
  enterpriseSimulation = null;
  lastSimulationReportId = null;
  seenEventKeys = [];
  contactMissingMinutes = DEFAULT_CONTACT_MISSING_MINUTES;
  contactMissingMinutesConfigured = false;
  constructor(storage = "memory", associationRadiusMetres = 50) {
    this.storage = storage;
    this.associationRadiusMetres = associationRadiusMetres;
  }
  snapshot() {
    return {
      devices: this.devices,
      telemetry: this.telemetry,
      alerts: this.alerts,
      running: this.running,
      storage: this.storage,
      technicians: this.technicians,
      techniciansInitialized: this.techniciansInitialized,
      tasks: this.tasks,
      sessions: this.sessions,
      deviceRequests: this.deviceRequests,
      enterpriseSimulation: this.enterpriseSimulation,
      lastSimulationReportId: this.lastSimulationReportId,
      seenEventKeys: this.seenEventKeys,
      contactMissingMinutes: this.contactMissingMinutes,
      contactMissingMinutesConfigured: this.contactMissingMinutesConfigured,
    };
  }
  restore(s) {
    this.devices = s.devices ?? [];
    this.telemetry = s.telemetry ?? [];
    this.running = s.running ?? true;
    this.technicians = s.technicians ?? [];
    this.techniciansInitialized = s.techniciansInitialized ?? false;
    this.tasks = s.tasks ?? this.tasks;
    this.sessions = (s.sessions ?? []).map((old) => {
      const { location: _removed, responsibleId: _legacyResponsible, ...session } = old;
      return {
        ...session,
        endPosition:
          session.endPosition?.source === "device" ? session.endPosition : null,
      };
    });
    this.deviceRequests = s.deviceRequests ?? [];
    this.enterpriseSimulation = s.enterpriseSimulation ?? null;
    this.lastSimulationReportId = s.lastSimulationReportId ?? null;
    this.seenEventKeys = s.seenEventKeys ?? [];
    // Older snapshots stored the default of 75 without marking operator changes.
    this.contactMissingMinutesConfigured = s.contactMissingMinutesConfigured ??
      (s.contactMissingMinutes != null && s.contactMissingMinutes !== 75);
    this.contactMissingMinutes = this.contactMissingMinutesConfigured
      ? s.contactMissingMinutes ?? DEFAULT_CONTACT_MISSING_MINUTES
      : DEFAULT_CONTACT_MISSING_MINUTES;
    this.alerts = (s.alerts ?? []).map((a) => ({
      ...a,
      status: a.resolvedAt ? "closed" : (a.status ?? "warning"),
      sessionId: a.sessionId ?? null,
      task: a.task ?? null,
      deadlineAt: a.deadlineAt ?? null,
      responseAt: a.responseAt ?? null,
      acknowledgedBy: a.acknowledgedBy ?? null,
      outcome: a.outcome ?? null,
      events: a.events ?? [],
      location: a.location?.source === "device" ? a.location : null,
      resetRequest: a.resetRequest?.status === "sending"
        ? { ...a.resetRequest, status: "failed", error: "Pedido interrompido antes da confirmação da fila TTN" }
        : (a.resetRequest ?? null),
    }));
  }
  seed() {
    const linkedDevices = new Set([...this.sessions, ...this.alerts, ...this.deviceRequests].map((item) => item.deviceId));
    const recordedDevices = new Set(this.telemetry.map((item) => item.deviceId));
    const nonHeartbeatDevices = new Set(this.telemetry.filter((item) => item.event_type !== "heartbeat").map((item) => item.deviceId));
    const retiredIds = new Set();
    for (const device of this.devices.filter(isDefaultSimulatedDevice)) {
      if (!device.archived && !linkedDevices.has(device.id) && !nonHeartbeatDevices.has(device.id)) continue;
      device.archived = true;
      retiredIds.add(device.id);
    }
    for (const work of this.sessions)
      if (retiredIds.has(work.deviceId)) work.deviceSource ??= "simulated";
    const unusedDefaults = this.devices.filter((device) => {
      if (isDefaultSimulatedDevice(device)) return !device.archived;
      return device.source === "real" &&
        ["GUARDIAN-001", "LILYGO-REAL-001"].includes(device.id) &&
        device.name === "LILYGO real · montagem por definir" &&
        !device.devEui && !device.ttnDeviceId && !device.identityHistory &&
        !device.lastSeen && !device.latest && !device.faults?.length &&
        !linkedDevices.has(device.id) && !recordedDevices.has(device.id);
    });
    if (unusedDefaults.length) {
      const removedIds = new Set(unusedDefaults.map((device) => device.id));
      this.devices = this.devices.filter((device) => !removedIds.has(device.id));
      this.telemetry = this.telemetry.filter((event) => !removedIds.has(event.deviceId));
      for (const id of removedIds) retiredIds.add(id);
    }
    for (const technician of this.technicians)
      if (retiredIds.has(technician.deviceId) && !this.activeSession(technician.deviceId)) technician.deviceId = null;
    if (!this.technicians.length && !this.techniciansInitialized)
      this.technicians = demoTechnicianNames.map((name, i) => ({
        id: "T-" + (i + 1),
        name,
        email: "tecnico" + (i + 1) + "@guardian.local",
        deviceId: null,
      }));
    this.techniciansInitialized = true;
    this.devices.filter((d) => d.source === "simulated").forEach((d, i) => {
      d.simulation ??= defaultSimulation(i);
      d.simulation.utc_valid ??= true;
      d.nextEventId ??= 1;
    });
    return unusedDefaults;
  }
  activeSession(deviceId) {
    return this.sessions.find((s) => s.deviceId === deviceId && !s.endedAt);
  }
  registerDevice(input, operator, now = Date.now()) {
    const data = deviceInputSchema.parse(input);
    if (this.devices.some((d) => d.id === data.id))
      throw new Error("ID interno já existe");
    if (data.devEui && this.devices.some((d) => d.devEui === data.devEui))
      throw new Error("DevEUI já associado a outro protótipo");
    const d = {
      ...data,
      lastSeen: null,
      latest: null,
      gpsReport: null,
      lastGpsFix: null,
      faults: [],
      ...(data.source === "simulated" ? { simulation: defaultSimulation(this.devices.filter((d) => d.source === "simulated").length), nextEventId: 1 } : {}),
      identityHistory: data.devEui
        ? [{ devEui: data.devEui, operator, at: new Date(now).toISOString() }]
        : [],
    };
    this.devices.push(d);
    return d;
  }
  bindDevice(id, eui, operator, now = Date.now()) {
    const devEui = devEuiSchema.parse(eui),
      d = this.devices.find((d) => d.id === id);
    if (!d || d.source !== "real")
      throw new Error("Escolhe um dispositivo real");
    if (d.devEui === devEui) return;
    if (this.activeSession(id))
      throw new Error(
        "Termina o trabalho antes de alterar a identidade do dispositivo",
      );
    if (
      this.devices.some((other) => other.id !== id && other.devEui === devEui)
    )
      throw new Error("DevEUI já associado a outro protótipo");
    d.devEui = devEui;
    d.identityHistory ??= [];
    d.identityHistory.push({
      devEui,
      operator,
      at: new Date(now).toISOString(),
    });
    d.lastSeen = null;
    d.latest = null;
    d.gpsReport = null;
    d.lastGpsFix = null;
    d.associationHeartbeat = null;
    d.latched = [];
  }
  bindTtnDevice(id, ttnDeviceId) {
    const device = this.devices.find((item) => item.id === id && item.source === "real");
    if (!device) throw new Error("Escolhe um dispositivo real");
    if (this.devices.some((item) => item.id !== id && item.ttnDeviceId === ttnDeviceId))
      throw new Error("ID de dispositivo TTN já associado a outro wearable");
    device.ttnDeviceId = ttnDeviceId;
  }
  assignDevice(technicianId, deviceId, now = Date.now()) {
    const tech = this.technicians.find((t) => t.id === technicianId);
    if (!tech) throw new Error("Técnico inexistente");
    if (tech.deviceId === deviceId) return;
    if (
      this.sessions.some(
        (s) =>
          !s.endedAt &&
          (s.technicianId === technicianId || s.deviceId === deviceId),
      )
    )
      throw new Error(
        "Termina os trabalhos envolvidos antes de alterar a atribuição",
      );
    if (deviceId && !this.devices.some((d) => d.id === deviceId && !d.archived))
      throw new Error("Dispositivo inexistente");
    if (
      deviceId &&
      this.technicians.some(
        (t) => t.id !== technicianId && t.deviceId === deviceId,
      )
    )
      throw new Error(
        "Dispositivo já atribuído: remove primeiro a atribuição anterior",
      );
    tech.deviceId = deviceId;
    tech.assignedAt = new Date(now).toISOString();
  }
  ingestUplink(uplink, now = Date.now()) {
    const d = this.devices.find(
      (d) => d.source === "real" && d.devEui === uplink.devEui,
    );
    if (!d) throw new Error("DevEUI não associado a um protótipo real");
    if (uplink.claimedDeviceId && uplink.claimedDeviceId !== d.id)
      throw new Error("ID interno não corresponde ao DevEUI recebido");
    if (uplink.telemetry.radio?.devEui !== d.devEui)
      throw new Error("Identidade LoRaWAN incoerente");
    this.ingest({ ...uplink.telemetry, deviceId: d.id }, now);
  }
  setContactMissingMinutes(value) {
    if (!Number.isInteger(value) || value <= HEARTBEAT_MINUTES || value > MAX_CONTACT_MISSING_MINUTES)
      throw new Error(`O limiar de contacto deve estar entre ${HEARTBEAT_MINUTES + 1} e ${MAX_CONTACT_MISSING_MINUTES} minutos`);
    this.contactMissingMinutes = value;
    this.contactMissingMinutesConfigured = true;
  }
  ingestWearable(input, now = Date.now()) {
    const e = wearableEventSchema.parse(input);
    const d = this.devices.find((item) => item.id === e.deviceId && item.source === e.source && !item.archived);
    if (!d) throw new Error("Dispositivo inexistente ou origem incoerente");
    if (e.source === "real" && d.devEui !== e.devEui)
      throw new Error("DevEUI não associado a este dispositivo");
    const key = eventKey(e);
    if (key && this.seenEventKeys.includes(key)) return false;
    if (key) this.seenEventKeys.push(key);
    const t = { ...e, id: eventUuid(e) ?? randomUUID(), timestamp: e.received_at, protocol: "wearable-fport3-v1" };
    this.telemetry.push(t);
    this.telemetry = this.telemetry.slice(-5000);
    if (!d.lastSeen || Date.parse(e.received_at) > Date.parse(d.lastSeen)) {
      d.lastSeen = e.received_at;
      d.latest = t;
      d.gpsReport = { valid: e.gps_valid, received_at: e.received_at };
      if (e.gps_valid) d.lastGpsFix = {
        latitude: e.latitude,
        longitude: e.longitude,
        received_at: e.received_at,
        gps_age_s: e.gps_age_s,
      };
    }
    const receivedAt = Date.parse(e.received_at);
    if (e.event_type === "heartbeat" && !d.simulationRunId && receivedAt <= now && !this.activeSession(d.id) &&
        (!d.associationAvailableAt || receivedAt >= Date.parse(d.associationAvailableAt)) &&
        (!d.associationHeartbeat || receivedAt > Date.parse(d.associationHeartbeat.received_at))) {
      d.associationHeartbeat = { ...e, observedAt: now };
      this.associateWearables(now);
    }
    if (e.event_type === "manual_sos" || e.event_type === "automatic_alarm") {
      const current = this.activeSession(d.id);
      const session = current && receivedAt >= Date.parse(current.deviceAssociatedAt ?? current.startedAt) ? current : null;
      const alert = {
        id: randomUUID(), deviceId: d.id, devEui: e.devEui,
        source: e.source, eventId: e.event_id, kind: e.event_type,
        ...(d.simulationRunId ? { simulationRunId: d.simulationRunId } : {}),
        fall_detected: e.fall_detected,
        cardiac_change_detected: e.cardiac_change_detected,
        createdAt: e.received_at, eventTimeUtc: e.event_time_utc,
        resolvedAt: null, acknowledged: false, status: "emergency",
        sessionId: session?.id ?? null, task: session?.task ?? null,
        technicianId: session?.technicianId ?? null, site: session?.site ?? null,
        plannedLocation: session?.plannedLocation ?? null,
        deadlineAt: null, responseAt: null, acknowledgedBy: null, outcome: null,
        events: [this.event("received", "Emergência recebida; estado local do wearable independente do incidente", Date.parse(e.received_at))],
        location: e.gps_valid ? {
          source: "device", latitude: e.latitude, longitude: e.longitude,
          received_at: e.received_at, gps_age_s: e.gps_age_s,
        } : null,
      };
      this.alerts.unshift(alert);
    }
    if (e.event_type === "reset_normal") {
      for (const alert of this.alerts.filter((item) =>
        item.deviceId === d.id && item.eventId === e.event_id && ["sending", "queued"].includes(item.resetRequest?.status))) {
        alert.resetRequest.status = "confirmed";
        alert.resetRequest.confirmedAt = e.received_at;
        alert.events.push(this.event("reset-normal-confirmed", "Confirmação RESET_NORMAL recebida; wearable regressou ao modo normal", Date.parse(e.received_at)));
      }
    }
    return true;
  }
  prepareResetNormal(alertId, operator, now = Date.now()) {
    const alert = this.alerts.find((item) => item.id === alertId);
    if (!alert || alert.resolvedAt || alert.source !== "real" ||
        !["manual_sos", "automatic_alarm"].includes(alert.kind))
      throw new Error("RESET_NORMAL exige uma emergência real ainda ativa");
    if (!alert.acknowledged)
      throw new Error("Assume primeiro o acompanhamento desta emergência antes de enviar RESET_NORMAL");
    const device = this.devices.find((item) => item.id === alert.deviceId && item.source === "real");
    if (!device?.devEui || !device?.ttnDeviceId)
      throw new Error("Associa o DevEUI e o ID do dispositivo na TTN antes de enviar RESET_NORMAL");
    if (["sending", "queued", "confirmed"].includes(alert.resetRequest?.status))
      throw new Error("Conflito: já existe um RESET_NORMAL enviado ou pendente para este incidente");
    const request = { id: randomUUID(), status: "sending", requestedAt: new Date(now).toISOString(), requestedBy: operator };
    alert.resetRequest = request;
    alert.events.push(this.event("reset-normal-requested", "Operador pediu RESET_NORMAL; a emergência só termina após confirmação do wearable", now));
    return { alertId: alert.id, deviceId: device.ttnDeviceId, requestId: request.id };
  }
  setResetNormalStatus(alertId, status, details = null, now = Date.now()) {
    const alert = this.alerts.find((item) => item.id === alertId);
    if (!alert?.resetRequest) throw new Error("Pedido RESET_NORMAL inexistente");
    if (status === "queued") {
      if (alert.resetRequest.status !== "confirmed") alert.resetRequest.status = "queued";
      alert.resetRequest.queuedAt = new Date(now).toISOString();
      alert.events.push(this.event("reset-normal-queued", "RESET_NORMAL aceite na fila de downlinks da TTN; aguarda confirmação do wearable", now));
    } else if (status === "failed") {
      alert.resetRequest.status = status;
      alert.resetRequest.error = String(details ?? "Falha ao colocar downlink na fila TTN").slice(0, 240);
      alert.events.push(this.event("reset-normal-failed", alert.resetRequest.error, now));
    }
  }
  simulationDevice(id, runId) {
    const device = this.devices.find((item) => item.id === id && item.source === "simulated");
    if (!device || device.archived || device.simulationRunId !== runId)
      throw new Error("Escolhe um dispositivo simulado disponível para este ensaio");
    return device;
  }
  configureSimulation(id, config, runId) {
    const d = this.simulationDevice(id, runId);
    d.simulation = simulationConfigSchema.parse(config);
    return d.simulation;
  }
  simulateEvent(id, input, now = Date.now(), runId) {
    const d = this.simulationDevice(id, runId);
    const request = simulationEventSchema.parse(input);
    const config = d.simulation ?? defaultSimulation(this.devices.filter((item) => item.source === "simulated").indexOf(d));
    const type = request.event_type;
    if (d.simulatedEmergencyActive && type !== "heartbeat")
      throw new Error("Emergência ativa no wearable simulado; reinicia o protótipo antes de outro evento");
    const automatic = type === "automatic_alarm" || type === "cancelled";
    const fall = automatic && !!request.fall_detected;
    const cardiac = automatic && !!request.cardiac_change_detected;
    if (runId && ((fall && config.accelerometerAvailable === false) || (cardiac && !config.bpm_valid)))
      throw new Error("O sensor necessário para este evento está indisponível");
    if (type === "automatic_alarm" && !fall && !cardiac)
      throw new Error("Indica queda e/ou alteração cardíaca experimental");
    const eventId = type === "heartbeat" ? null : d.nextEventId++;
    const receivedAt = new Date(now).toISOString();
    const event = {
      source: "simulated", deviceId: id, devEui: null,
      payload_version: 1, event_type: type, event_id: eventId,
      manual_sos: type === "manual_sos",
      fall_detected: fall, cardiac_change_detected: cardiac,
      bpm_valid: config.bpm_valid,
      bpm_mean: config.bpm_valid ? config.bpm_mean : null,
      bpm_reference: config.bpm_valid ? config.bpm_reference : null,
      gps_valid: config.gps_valid,
      latitude: config.gps_valid ? config.latitude : null,
      longitude: config.gps_valid ? config.longitude : null,
      gps_age_s: config.gps_valid ? 0 : null,
      event_time_utc: config.utc_valid ? receivedAt : null,
      received_at: receivedAt,
      cancel_elapsed_s: type === "cancelled" ? (request.cancel_elapsed_s ?? 3) : null,
    };
    this.ingestWearable(event, now);
    if (type === "manual_sos" || type === "automatic_alarm") d.simulatedEmergencyActive = true;
    return event;
  }
  restartSimulation(id, runId) {
    const d = this.simulationDevice(id, runId);
    d.simulatedEmergencyActive = false;
  }
  tickWearables(now = Date.now()) {
    if (!this.running) return false;
    let changed = false;
    for (const d of this.devices.filter((item) => item.source === "simulated" && !item.simulationRunId && !item.archived)) {
      if (d.simulation?.paused) continue;
      if (!d.lastSeen || now - Date.parse(d.lastSeen) >= HEARTBEAT_MS) {
        this.simulateEvent(d.id, { event_type: "heartbeat" }, now);
        changed = true;
      }
    }
    return changed;
  }
  associateWearables(now) {
    const pending = this.sessions.filter(s => !s.endedAt && !s.deviceId && s.plannedLocation);
    if (!pending.length) return false;
    const occupied = new Set(this.sessions.filter(s => !s.endedAt && s.deviceId).map(s => s.deviceId));
    const devices = new Map(this.devices.map(device => [device.id, device]));
    const reserved = new Set();
    let changed = false;
    for (const work of pending) {
      const previous = work.associationCandidates ?? [];
      const remaining = previous.filter(candidate =>
        !occupied.has(candidate.deviceId) && this.validAssociationCandidate(work, devices.get(candidate.deviceId), candidate));
      if (remaining.length) {
        for (const candidate of remaining) reserved.add(candidate.deviceId);
        if (remaining.length !== previous.length) {
          work.associationCandidates = remaining;
          changed = true;
        }
      } else if (work.associationStatus !== "pending" || previous.length) {
        work.associationStatus = "pending";
        delete work.associationCandidates;
        delete work.associationConflictAt;
        changed = true;
      }
    }

    const available = this.devices.filter(d => {
      const e = d.associationHeartbeat;
      if (d.archived || d.simulationRunId || occupied.has(d.id) || reserved.has(d.id) || !e?.gps_valid || d.simulation?.paused) return false;
      const age = now - Date.parse(e.received_at);
      return age >= 0 && age + e.gps_age_s * 1000 <= ASSOCIATION_MAX_GPS_AGE_MS;
    });

    const matches = new Map();
    const worksByDevice = new Map();
    for (const work of pending) {
      if (work.associationCandidates?.length) continue;
      const options = [];
      for (const device of available) {
        const heartbeat = device.associationHeartbeat;
        if (device.source !== work.deviceSource ||
            Date.parse(heartbeat.received_at) < Date.parse(work.startedAt)) continue;
        const distance = distanceMetres(work.plannedLocation, heartbeat);
        if (distance > this.associationRadiusMetres) continue;
        options.push({ device, heartbeat, distanceMetres: Math.round(distance) });
        if (!worksByDevice.has(device.id)) worksByDevice.set(device.id, []);
        worksByDevice.get(device.id).push(work);
      }
      if (options.length) matches.set(work, options);
    }

    for (const firstWork of matches.keys()) {
      const group = new Map();
      const connectedWorks = new Set([firstWork]);
      const connectedDevices = new Set();
      let settling = false;
      for (const work of connectedWorks) {
        const options = matches.get(work);
        matches.delete(work);
        group.set(work, options);
        for (const { device, heartbeat } of options) {
          if (connectedDevices.has(device.id)) continue;
          connectedDevices.add(device.id);
          if (now - heartbeat.observedAt < ASSOCIATION_SETTLE_MS) settling = true;
          for (const related of worksByDevice.get(device.id)) connectedWorks.add(related);
        }
      }
      if (settling) continue;
      for (const { work, options, ambiguous } of closestAssignments(group)) {
        if (!options.length) continue;
        if (ambiguous) {
          work.associationStatus = "ambiguous";
          work.associationCandidates = options.sort((a, b) => a.distanceMetres - b.distanceMetres ||
            a.device.id.localeCompare(b.device.id)).map(({ device, heartbeat, distanceMetres }) => ({
            deviceId: device.id, devEui: device.devEui ?? null, distanceMetres,
            position: {
              latitude: heartbeat.latitude, longitude: heartbeat.longitude,
              received_at: heartbeat.received_at, gps_age_s: heartbeat.gps_age_s,
            },
          }));
        } else {
          const [{ device, heartbeat }] = options;
          this.associateDeviceWithWork(work, device, heartbeat, now, "Wearable associado por proximidade: " + device.id);
        }
        changed = true;
      }
    }
    return changed;
  }

  validAssociationCandidate(work, device, candidate) {
    return device && !device.archived && !device.simulationRunId && !device.simulation?.paused &&
      device.source === work.deviceSource && (device.devEui ?? null) === candidate.devEui &&
      (!device.associationAvailableAt ||
        Date.parse(candidate.position.received_at) >= Date.parse(device.associationAvailableAt));
  }

  assignAmbiguousWearable(workId, deviceId, operator, now = Date.now()) {
    const work = this.sessions.find(item => item.id === workId && !item.endedAt && !item.deviceId);
    const candidate = work?.associationCandidates?.find(item => item.deviceId === deviceId);
    const device = this.devices.find(item => item.id === deviceId);
    if (!candidate || !this.validAssociationCandidate(work, device, candidate) || this.activeSession(deviceId)) {
      throw Object.assign(new Error("A atribuição já não está disponível. Revê os candidatos do trabalho."), { status: 409 });
    }
    this.associateDeviceWithWork(work, device, candidate.position, now,
      `Wearable atribuído manualmente por ${operator}: ${device.id}`);
    this.associateWearables(now);
    return work;
  }

  associateDeviceWithWork(work, device, { latitude, longitude, received_at, gps_age_s }, now, detail) {
    work.deviceId = device.id;
    work.deviceAssociatedAt = new Date(now).toISOString();
    work.associationStatus = "associated";
    delete work.associationCandidates;
    delete work.associationConflictAt;
    work.associationPosition = { latitude, longitude, received_at, gps_age_s };
    device.associationHeartbeat = null;
    work.events.push(this.event("device-associated", detail, now));
  }
  checkWorkDeadlines(now) {
    let changed = false;
    const alerted = new Set(this.alerts.filter(a => a.kind === "overdue").map(a => a.sessionId));
    for (const s of this.sessions) {
      if (s.simulationRunId || s.endedAt || now < Date.parse(s.expectedEndAt) || alerted.has(s.id)) continue;
      const d = this.devices.find(item => item.id === s.deviceId);
      this.alerts.unshift({
        id: randomUUID(), kind: "overdue", source: d?.source ?? s.deviceSource ?? null,
        deviceId: s.deviceId, devEui: d?.devEui ?? null, sessionId: s.id,
        technicianId: s.technicianId, task: s.task, site: s.site, plannedLocation: s.plannedLocation ?? null,
        expectedEndAt: s.expectedEndAt, deadlineAt: null, createdAt: new Date(now).toISOString(),
        status: "warning", acknowledged: false, acknowledgedBy: null, resolvedAt: null, responseAt: null, outcome: null,
        events: [this.event("detected", "Prazo do trabalho ultrapassado", now)], location: null,
      });
      changed = true;
    }
    return changed;
  }
  event(kind, detail, now, id = randomUUID()) {
    return { id, kind, detail, at: new Date(now).toISOString() };
  }
  addTask(name) {
    if (this.tasks.some((task) => task.name.toLowerCase() === name.toLowerCase()))
      throw new Error("Conflito: já existe um tipo de trabalho com esse nome");
    const task = { id: randomUUID(), name };
    this.tasks.push(task);
    return task;
  }
  startSession(technicianId, input, now = Date.now()) {
    const repeated = this.sessions.find(
      (s) =>
        s.technicianId === technicianId &&
        s.events.some((e) => e.id === input.operationId),
    );
    if (repeated) return repeated;
    const tech = this.technicians.find((t) => t.id === technicianId);
    if (!tech) throw new Error("Técnico inexistente");
    const deviceId = input.plannedLocation ? null : tech.deviceId,
      d = this.devices.find((d) => d.id === deviceId);
    if (!input.plannedLocation && (!d || d.archived))
      throw new Error("Associa primeiro um dispositivo ao técnico");
    if (d?.source === "real" && !d.devEui)
      throw new Error("Associa primeiro o DevEUI do protótipo real");
    const task = this.tasks.find((item) => item.id === input.task);
    if (!task) throw new Error("Tipo de trabalho inexistente");
    if (
      this.sessions.some(
        (s) =>
          !s.endedAt &&
          (s.technicianId === technicianId || (deviceId && s.deviceId === deviceId)),
      )
    )
      throw new Error("Já existe uma sessão em curso");
    const began = input.occurredAt ? Date.parse(input.occurredAt) : now;
    if (began > now + 60000 || began < now - 86400000)
      throw new Error(
        "Hora de início fora da janela de sincronização de 24 horas",
      );
    const s = {
      id: randomUUID(),
      technicianId,
      deviceId,
      ...(input.plannedLocation ? {
        plannedLocation: input.plannedLocation,
        deviceSource: input.deviceSource ?? "real",
        associationStatus: "pending",
        deviceAssociatedAt: null,
      } : {}),
      task: task.id,
      site: input.site,
      startedAt: new Date(began).toISOString(),
      expectedEndAt: new Date(
        began + input.durationMinutes * 60000,
      ).toISOString(),
      endedAt: null,
      endPosition: null,
      version: 1,
      lastMobileSyncAt: new Date(now).toISOString(),
      events: [
        this.event(
          "start",
          "Sessão iniciada: " + task.name,
          now,
          input.operationId,
        ),
      ],
    };
    this.sessions.unshift(s);
    return s;
  }
  updateSession(technicianId, id, input, now = Date.now()) {
    const s = this.sessions.find(
      (s) => s.id === id && s.technicianId === technicianId,
    );
    if (!s) throw new Error("Sessão inexistente");
    if (s.events.some((e) => e.id === input.operationId)) return s;
    if (s.endedAt) throw new Error("Sessão terminada");
    if (!["task", "extend", "finish"].includes(input.action))
      throw new Error("Ação de sessão não suportada");
    if (s.version !== input.expectedVersion)
      throw new Error(
        "Conflito de sincronização: revê a sessão antes de reenviar",
      );
    let detail = "";
    if (input.action === "task") {
      const task = this.tasks.find((item) => item.id === input.task);
      if (!task) throw new Error("Tipo de trabalho inexistente");
      s.task = task.id;
      detail = "Tipo de trabalho alterado para " + task.name;
    }
    if (input.action === "extend") {
      if (!input.minutes) throw new Error("Indica os minutos");
      s.expectedEndAt = new Date(
        Math.max(now, Date.parse(s.expectedEndAt)) + input.minutes * 60000,
      ).toISOString();
      detail = "Sessão prolongada por " + input.minutes + " minutos";
    }
    if (input.action === "finish") {
      const device = this.devices.find(d => d.id === s.deviceId);
      s.endPosition = structuredClone(selectPosition(device, now));
      s.endedAt = new Date(now).toISOString();
      delete s.associationCandidates;
      delete s.associationConflictAt;
      if (device) {
        device.associationHeartbeat = null;
        device.associationAvailableAt = s.endedAt;
      }
      detail = "Sessão terminada pelo técnico";
    }
    s.version++;
    s.lastMobileSyncAt = new Date(now).toISOString();
    s.events.push(this.event(input.action, detail, now, input.operationId));
    return s;
  }
  incident(d, kind, now) {
    const session = this.activeSession(d.id);
    const exists = this.alerts.find(
      (a) => a.deviceId === d.id && a.kind === kind && !a.resolvedAt,
    );
    if (exists) return exists;
    const challenge = ["fall", "immobility", "overdue"].includes(kind);
    const a = {
      id: randomUUID(),
      deviceId: d.id,
      devEui: d.devEui ?? null,
      kind,
      createdAt: new Date(now).toISOString(),
      resolvedAt: null,
      acknowledged: false,
      status:
        kind === "sos"
          ? "emergency"
          : challenge
            ? "awaiting-confirmation"
            : "warning",
      sessionId: session?.id ?? null,
      task: session?.task ?? null,
      deadlineAt: challenge
        ? new Date(
            now +
              (profiles[session?.task] ?? profiles.ground).confirmationSeconds * 1000,
          ).toISOString()
        : null,
      responseAt: null,
      acknowledgedBy: null,
      outcome: null,
      events: [this.event("detected", "Incidente detetado", now)],
      location: structuredClone(selectPosition(d, now)),
    };
    this.alerts.unshift(a);
    if (challenge)
      this.deviceRequests.push({
        id: randomUUID(),
        deviceId: d.id,
        incidentId: a.id,
        createdAt: a.createdAt,
        delivery: d.source === "simulated" ? "simulated" : "pending-adapter",
        message:
          kind === "overdue"
            ? "Terminar ou prolongar a sessão no telemóvel"
            : "Confirmar no botão Estou bem",
      });
    return a;
  }
  conditions(d, kinds, now) {
    const previous = d.latched ?? [];
    for (const kind of kinds)
      if (!previous.includes(kind)) this.incident(d, kind, now);
    d.latched = kinds;
  }
  confirm(deviceId, now = Date.now()) {
    for (const a of this.alerts.filter(
      (a) =>
        a.deviceId === deviceId &&
        !a.resolvedAt &&
        ["fall", "immobility", "overdue", "sos"].includes(a.kind),
    )) {
      // Uma resposta não elimina uma emergência nem encerra o incidente.
      if (!a.responseAt) {
        if (
          a.deadlineAt &&
          now >= Date.parse(a.deadlineAt) &&
          a.status === "awaiting-confirmation"
        ) {
          a.status = "emergency";
          a.events.push(
            this.event(
              "escalated",
              "Prazo de confirmação ultrapassado sem resposta",
              now,
            ),
          );
        }
        a.responseAt = new Date(now).toISOString();
        if (a.status !== "emergency") a.status = "responded";
        a.events.push(
          this.event(
            "device-response",
            "Técnico respondeu no botão Estou bem; aguarda avaliação do operador",
            now,
          ),
        );
      }
    }
  }
  acknowledge(id, operator, now = Date.now()) {
    const a = this.alerts.find((a) => a.id === id);
    if (!a || a.resolvedAt)
      throw new Error("Incidente inexistente ou encerrado");
    if (!a.acknowledged) {
      a.acknowledged = true;
      a.acknowledgedBy = operator;
      a.events.push(
        this.event(
          "acknowledged",
          "Acompanhamento assumido por " + operator,
          now,
        ),
      );
    }
  }
  close(id, outcome, operator, now = Date.now()) {
    const a = this.alerts.find((a) => a.id === id);
    if (!a || a.resolvedAt)
      throw new Error("Incidente inexistente ou encerrado");
    if (!a.acknowledged)
      throw new Error("Assume o acompanhamento antes de encerrar");
    if (outcome.trim().length < 5) throw new Error("Regista o resultado");
    a.status = "closed";
    a.resolvedAt = new Date(now).toISOString();
    a.outcome = outcome.trim();
    a.events.push(this.event("closed", operator + ": " + a.outcome, now));
  }
  ingest(t, now = Date.now()) {
    const d = this.devices.find((d) => d.id === t.deviceId && !d.archived);
    if (!d) throw new Error("Dispositivo desconhecido");
    if (this.telemetry.some((x) => x.id === t.id)) return;
    this.telemetry.push({ ...t, protocol: "legacy-normalized" });
    this.telemetry = this.telemetry.slice(-5000);
    if (t.gps) {
      if (
        !d.gpsReport ||
        Date.parse(t.gps.capturedAt) >= Date.parse(d.gpsReport.capturedAt)
      )
        d.gpsReport = structuredClone(t.gps);
      if (
        t.gps.fix &&
        (!d.lastGpsFix ||
          Date.parse(t.gps.capturedAt) >= Date.parse(d.lastGpsFix.capturedAt))
      )
        d.lastGpsFix = structuredClone(t.gps);
    }
    if (d.latest && d.latest.timestamp > t.timestamp) return;
    d.latest = t;
    d.lastSeen = t.timestamp;
    const s = this.activeSession(d.id),
      profile = profiles[s?.task] ?? profiles.ground;
    const kinds = [];
    if (t.sos) kinds.push("sos");
    if (s) {
      if (t.fall) kinds.push("fall");
      if (t.immobileSeconds >= profile.inactivitySeconds)
        kinds.push("immobility");
      if (
        t.heartRate !== null &&
        t.heartRateQuality === "valid" &&
        t.heartRate > profile.heartRateLimit
      )
        kinds.push("high-heart-rate");
    }
    if (t.battery !== null && t.battery < 20) kinds.push("low-battery");
    // Prazos de trabalho são independentes da telemetria.
    if (
      d.latched?.includes("overdue") &&
      s &&
      now >= Date.parse(s.expectedEndAt)
    )
      kinds.push("overdue");
    this.conditions(d, kinds, now);
    if (t.iAmOk) this.confirm(d.id, now);
  }
  tick(now = Date.now()) {
    if (this.running)
      for (const d of this.devices.filter((d) => d.source === "simulated" && !d.simulationRunId && !d.archived)) {
        if (d.faults.includes("offline")) {
          continue;
        }
        const p = profiles[this.activeSession(d.id)?.task] ?? profiles.ground;
        const index = this.devices.indexOf(d);
        const gps = d.faults.includes("gps-no-fix")
          ? {
              fix: false,
              capturedAt: new Date(now).toISOString(),
              satellites: 0,
            }
          : {
              fix: true,
              latitude: d.simulationOrigin?.latitude ?? (38.72 + index * 0.0003 + Math.sin(now / 60000) * 0.0001),
              longitude: d.simulationOrigin?.longitude ?? (-9.14 - index * 0.0003),
              capturedAt: new Date(now).toISOString(),
              accuracy: 8,
              altitude: 30,
              satellites: 9,
            };
        this.ingest(
          {
            id: randomUUID(),
            deviceId: d.id,
            timestamp: new Date(now).toISOString(),
            heartRate: d.faults.includes("high-heart-rate")
              ? 180
              : Math.round(73 + Math.random() * 12),
            heartRateQuality: "valid",
            battery: d.faults.includes("low-battery") ? 12 : 88,
            rssi: -78,
            gps,
            acceleration: { x: 0.02, y: 0.03, z: 1 },
            immobileSeconds: d.faults.includes("immobility")
              ? p.inactivitySeconds + 5
              : 0,
            fall: d.faults.includes("fall"),
            sos: d.faults.includes("sos"),
            iAmOk: false,
          },
          now,
        );
      }
    for (const d of this.devices) {
      if (d.archived) continue;
      const s = this.activeSession(d.id);
      const kinds = [...(d.latched ?? [])].filter(
        (k) => k !== "offline" && k !== "overdue",
      );
      const offline =
        s &&
        ((d.source === "simulated" && d.faults.includes("offline")) ||
          now - Date.parse(d.lastSeen ?? s.startedAt) > 60000);
      if (offline) kinds.push("offline");
      if (s && now >= Date.parse(s.expectedEndAt)) kinds.push("overdue");
      this.conditions(d, kinds, now);
    }
    for (const a of this.alerts)
      if (
        !a.resolvedAt &&
        a.deadlineAt &&
        !a.responseAt &&
        now >= Date.parse(a.deadlineAt) &&
        a.status === "awaiting-confirmation"
      ) {
        a.status = "emergency";
        a.events.push(
          this.event(
            "escalated",
            "Prazo de confirmação ultrapassado sem resposta",
            now,
          ),
        );
      }
  }
}
