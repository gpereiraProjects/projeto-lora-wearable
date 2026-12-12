import { simulationStatus } from "../simulation/enterpriseSimulation.js";

export function technicianWork({ associationCandidates: _operatorCandidates, ...work }) {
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
