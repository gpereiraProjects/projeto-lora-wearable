import { randomUUID } from "node:crypto";
import {
  profiles,
  taskLabels,
  selectPosition,
  deviceInputSchema,
  devEuiSchema,
} from "./domain/contracts.js";
import { eventKey, eventUuid, simulationConfigSchema, simulationEventSchema, wearableEventSchema } from "./wearable.js";

const simulationPlaces = [
  [38.7223, -9.1393], [41.1579, -8.6291], [40.2033, -8.4103],
  [37.0194, -7.9304], [38.5714, -7.9135], [41.5454, -8.4265],
];
const defaultSimulation = (index) => ({
  latitude: simulationPlaces[index % simulationPlaces.length][0],
  longitude: simulationPlaces[index % simulationPlaces.length][1],
  gps_valid: true,
  bpm_valid: true,
  bpm_mean: 72 + index * 3,
  bpm_reference: 75,
  utc_valid: true,
  paused: false,
});
export class Engine {
  storage;
  devices = [];
  telemetry = [];
  alerts = [];
  running = true;
  technicians = [];
  responsibles = [];
  sessions = [];
  deviceRequests = [];
  seenEventKeys = [];
  contactMissingMinutes = 75;
  constructor(storage = "memory") {
    this.storage = storage;
  }
  snapshot() {
    return {
      devices: this.devices,
      telemetry: this.telemetry,
      alerts: this.alerts,
      running: this.running,
      storage: this.storage,
      technicians: this.technicians,
      responsibles: this.responsibles,
      sessions: this.sessions,
      deviceRequests: this.deviceRequests,
      seenEventKeys: this.seenEventKeys,
      contactMissingMinutes: this.contactMissingMinutes,
    };
  }
  restore(s) {
    this.devices = s.devices ?? [];
    this.telemetry = s.telemetry ?? [];
    this.running = s.running ?? true;
    this.technicians = s.technicians ?? [];
    this.responsibles = s.responsibles ?? [];
    this.sessions = (s.sessions ?? []).map((old) => {
      const { location: _removed, ...session } = old;
      return {
        ...session,
        endPosition:
          session.endPosition?.source === "device" ? session.endPosition : null,
      };
    });
    this.deviceRequests = s.deviceRequests ?? [];
    this.seenEventKeys = s.seenEventKeys ?? [];
    this.contactMissingMinutes = s.contactMissingMinutes ?? 75;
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
    if (!this.devices.length)
      this.devices = Array.from({ length: 6 }, (_, i) => ({
        id: "GUARDIAN-" + String(i + 1).padStart(3, "0"),
        name:
          i === 0
            ? "LILYGO real · montagem por definir"
            : "Dispositivo simulado " + i,
        source: i === 0 ? "real" : "simulated",
        lastSeen: null,
        latest: null,
        faults: [],
        ...(i ? { simulation: defaultSimulation(i - 1), nextEventId: 1 } : {}),
      }));
    if (!this.devices.some((d) => d.source === "real"))
      this.devices.push({
        id: "LILYGO-REAL-001",
        name: "LILYGO real · montagem por definir",
        source: "real",
        lastSeen: null,
        latest: null,
        faults: [],
      });
    if (!this.responsibles.length)
      this.responsibles = [
        {
          id: "R-1",
          name: "Responsável de operações",
          contact: "Contacto interno a configurar",
        },
        {
          id: "R-2",
          name: "Responsável da equipa de campo",
          contact: "Contacto interno a configurar",
        },
      ];
    if (!this.technicians.length)
      this.technicians = this.devices.map((d, i) => ({
        id: "T-" + (i + 1),
        name:
          [
            "Ana Silva",
            "João Costa",
            "Maria Santos",
            "Pedro Ferreira",
            "Inês Almeida",
            "Miguel Sousa",
          ][i] ?? "Técnico " + (i + 1),
        email: "tecnico" + (i + 1) + "@guardian.local",
        deviceId: d.id,
      }));
    this.devices.filter((d) => d.source === "simulated").forEach((d, i) => {
      d.simulation ??= defaultSimulation(i);
      d.simulation.utc_valid ??= true;
      d.nextEventId ??= 1;
    });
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
    if (deviceId && !this.devices.some((d) => d.id === deviceId))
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
    if (!Number.isInteger(value) || value < 31 || value > 1440)
      throw new Error("O limiar de contacto deve estar entre 31 e 1440 minutos");
    this.contactMissingMinutes = value;
  }
  ingestWearable(input) {
    const e = wearableEventSchema.parse(input);
    const d = this.devices.find((item) => item.id === e.deviceId && item.source === e.source);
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
    if (e.event_type === "manual_sos" || e.event_type === "automatic_alarm") {
      const session = this.activeSession(d.id);
      const alert = {
        id: randomUUID(), deviceId: d.id, devEui: e.devEui,
        source: e.source, eventId: e.event_id, kind: e.event_type,
        fall_detected: e.fall_detected,
        cardiac_change_detected: e.cardiac_change_detected,
        createdAt: e.received_at, eventTimeUtc: e.event_time_utc,
        resolvedAt: null, acknowledged: false, status: "emergency",
        sessionId: session?.id ?? null, task: session?.task ?? null,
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
    if (!alert || alert.resolvedAt || alert.source !== "real")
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
  configureSimulation(id, config) {
    const d = this.devices.find((item) => item.id === id && item.source === "simulated");
    if (!d) throw new Error("Escolhe um dispositivo simulado");
    d.simulation = simulationConfigSchema.parse(config);
  }
  simulateEvent(id, input, now = Date.now()) {
    const d = this.devices.find((item) => item.id === id && item.source === "simulated");
    if (!d) throw new Error("Escolhe um dispositivo simulado");
    const request = simulationEventSchema.parse(input);
    const config = d.simulation ?? defaultSimulation(this.devices.filter((item) => item.source === "simulated").indexOf(d));
    const type = request.event_type;
    if (d.simulatedEmergencyActive && type !== "heartbeat")
      throw new Error("Emergência ativa no wearable simulado; reinicia o protótipo antes de outro evento");
    const automatic = type === "automatic_alarm" || type === "cancelled";
    const fall = automatic && !!request.fall_detected;
    const cardiac = automatic && !!request.cardiac_change_detected;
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
    this.ingestWearable(event);
    if (type === "manual_sos" || type === "automatic_alarm") d.simulatedEmergencyActive = true;
    return event;
  }
  restartSimulation(id) {
    const d = this.devices.find((item) => item.id === id && item.source === "simulated");
    if (!d) throw new Error("Escolhe um dispositivo simulado");
    d.simulatedEmergencyActive = false;
  }
  tickWearables(now = Date.now()) {
    if (!this.running) return;
    for (const d of this.devices.filter((item) => item.source === "simulated")) {
      if (d.simulation?.paused) continue;
      if (!d.lastSeen || now - Date.parse(d.lastSeen) >= 30 * 60000)
        this.simulateEvent(d.id, { event_type: "heartbeat" }, now);
    }
  }
  event(kind, detail, now, id = randomUUID()) {
    return { id, kind, detail, at: new Date(now).toISOString() };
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
    const deviceId = tech.deviceId,
      d = this.devices.find((d) => d.id === deviceId);
    if (!deviceId || !d)
      throw new Error("Associa primeiro um dispositivo ao técnico");
    if (d.source === "real" && !d.devEui)
      throw new Error("Associa primeiro o DevEUI do protótipo real");
    if (!this.responsibles.some((r) => r.id === input.responsibleId))
      throw new Error("Responsável inexistente");
    if (
      this.sessions.some(
        (s) =>
          !s.endedAt &&
          (s.technicianId === technicianId || s.deviceId === tech.deviceId),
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
      responsibleId: input.responsibleId,
      task: input.task,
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
          "Sessão iniciada: " + taskLabels[input.task],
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
      if (!input.task) throw new Error("Indica a tarefa");
      s.task = input.task;
      detail = "Perfil alterado para " + taskLabels[s.task];
    }
    if (input.action === "extend") {
      if (!input.minutes) throw new Error("Indica os minutos");
      s.expectedEndAt = new Date(
        Math.max(now, Date.parse(s.expectedEndAt)) + input.minutes * 60000,
      ).toISOString();
      detail = "Sessão prolongada por " + input.minutes + " minutos";
    }
    if (input.action === "finish") {
      s.endPosition = structuredClone(
        selectPosition(
          this.devices.find((d) => d.id === s.deviceId),
          now,
        ),
      );
      s.endedAt = new Date(now).toISOString();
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
              profiles[session?.task ?? "ground"].confirmationSeconds * 1000,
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
    const d = this.devices.find((d) => d.id === t.deviceId);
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
      profile = profiles[s?.task ?? "ground"];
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
      for (const d of this.devices.filter((d) => d.source === "simulated")) {
        if (d.faults.includes("offline")) {
          continue;
        }
        const p = profiles[this.activeSession(d.id)?.task ?? "ground"];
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
