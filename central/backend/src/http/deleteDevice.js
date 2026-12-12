export function deviceDeletion(engine, id) {
  const device = engine.devices.find((item) => item.id === id);
  if (!device) throw Object.assign(new Error("Wearable inexistente."), { status: 404 });
  const relatedAlerts = engine.alerts.filter((item) => item.deviceId === id);
  const removedAlertIds = relatedAlerts.filter((item) => !engine.sessions.some((work) => work.id === item.sessionId)).map((item) => item.id);
  const alertIds = relatedAlerts.map((item) => item.id);
  const runIds = [...new Set([device.simulationRunId, ...engine.sessions.filter((work) => work.deviceId === id).map((work) => work.simulationRunId)].filter(Boolean))];
  const summary = { devices: 1, telemetry: engine.telemetry.filter((item) => item.deviceId === id).length,
    worksDetached: 0, incidentsRemoved: removedAlertIds.length, incidentsDetached: alertIds.length - removedAlertIds.length };
  for (const technician of engine.technicians) if (technician.deviceId === id) { technician.deviceId = null; technician.assignedAt = null; }
  for (const work of engine.sessions) {
    if (work.deviceId === id) {
      work.deviceId = null;
      work.deviceAssociatedAt = null;
      work.associationPosition = null;
      work.endPosition = null;
      work.deviceSource ??= device.source;
      work.associationStatus = work.endedAt ? "unassociated" : "pending";
      work.version = (work.version ?? 0) + 1;
      work.events = (work.events ?? []).filter((event) => event.kind !== "device-associated");
      summary.worksDetached++;
    }
    if (work.associationCandidates?.some((candidate) => candidate.deviceId === id)) {
      // Reassess ambiguity using new heartbeats; never leave an unselectable candidate.
      delete work.associationCandidates;
      delete work.associationConflictAt;
      if (!work.deviceId && !work.endedAt) work.associationStatus = "pending";
    }
  }
  engine.alerts = engine.alerts.filter((item) => !removedAlertIds.includes(item.id));
  for (const alert of engine.alerts) if (alert.deviceId === id) {
    alert.deviceId = null;
    alert.devEui = null;
    alert.location = null;
    delete alert.resetRequest;
  }
  engine.deviceRequests = engine.deviceRequests.filter((item) => item.deviceId !== id && !alertIds.includes(item.incidentId));
  engine.telemetry = engine.telemetry.filter((item) => item.deviceId !== id);
  engine.seenEventKeys = engine.seenEventKeys.filter((key) => {
    const identity = key.split(":")[1];
    return identity !== id && identity !== device.devEui;
  });
  if (engine.enterpriseSimulation) engine.enterpriseSimulation.jobs = engine.enterpriseSimulation.jobs.filter((job) => job.deviceId !== id);
  if (runIds.includes(engine.lastSimulationReportId)) engine.lastSimulationReportId = null;
  engine.devices = engine.devices.filter((item) => item.id !== id);
  return { kind: "device", id, devEui: device.devEui, ttnDeviceId: device.ttnDeviceId, alertIds, removedAlertIds, runIds, summary };
}
