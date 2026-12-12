export function technicianDeletion(engine, id, now = Date.now()) {
  const technician = engine.technicians.find((item) => item.id === id);
  if (!technician) throw Object.assign(new Error("Técnico inexistente."), { status: 404 });
  const works = engine.sessions.filter((item) => item.technicianId === id);
  const intervals = works.filter((work) => work.deviceId).map((work) => ({ deviceId: work.deviceId,
    start: work.deviceAssociatedAt ?? work.startedAt, end: work.endedAt ?? new Date(now).toISOString() }));
  if (technician.deviceId && technician.assignedAt && !engine.sessions.some((work) => work.deviceId === technician.deviceId && work.technicianId !== id))
    intervals.push({ deviceId: technician.deviceId, start: technician.assignedAt, end: new Date(now).toISOString() });
  const workIds = new Set(works.map((item) => item.id));
  const ownsReading = (item) => item.technicianId === id || workIds.has(item.sessionId) || intervals.some((period) =>
    period.deviceId === item.deviceId && Date.parse(item.received_at ?? item.timestamp ?? item.capturedAt) >= Date.parse(period.start) &&
    Date.parse(item.received_at ?? item.timestamp ?? item.capturedAt) <= Date.parse(period.end));
  const alerts = engine.alerts.filter((item) => item.technicianId === id || workIds.has(item.sessionId) ||
    (!item.sessionId && ownsReading({ ...item, timestamp: item.createdAt })));
  const alertIds = new Set(alerts.map((item) => item.id));
  const runIds = [...new Set([technician.simulationRunId, ...works.map((item) => item.simulationRunId)].filter(Boolean))];
  const summary = { technicians: 1, works: works.length, incidents: alerts.length, telemetry: engine.telemetry.filter(ownsReading).length,
    requests: engine.deviceRequests.filter((item) => alertIds.has(item.incidentId)).length, devicesReleased: 0 };
  engine.technicians = engine.technicians.filter((item) => item.id !== id);
  engine.techniciansInitialized = true;
  engine.sessions = engine.sessions.filter((item) => !workIds.has(item.id));
  engine.alerts = engine.alerts.filter((item) => !alertIds.has(item.id));
  engine.deviceRequests = engine.deviceRequests.filter((item) => !alertIds.has(item.incidentId));
  engine.telemetry = engine.telemetry.filter((item) => !ownsReading(item));
  for (const device of engine.devices) {
    const released = !engine.sessions.some((work) => work.deviceId === device.id && !work.endedAt) &&
      (works.some((work) => work.deviceId === device.id && !work.endedAt) || technician.deviceId === device.id || device.technicianId === id);
    if (released) {
      device.associationHeartbeat = null;
      device.associationAvailableAt = new Date(now).toISOString();
      summary.devicesReleased++;
    }
    if (device.technicianId === id) device.technicianId = null;
    for (const key of ["latest", "lastGpsFix", "gpsReport", "associationHeartbeat"]) {
      if (device[key] && (released || ownsReading({ ...device[key], deviceId: device.id }))) device[key] = null;
    }
    if (released || ownsReading({ deviceId: device.id, timestamp: device.lastSeen })) device.lastSeen = null;
  }
  if (engine.enterpriseSimulation) engine.enterpriseSimulation.jobs = engine.enterpriseSimulation.jobs.filter((job) =>
    job.technicianId !== id && !workIds.has(job.workId));
  if (runIds.includes(engine.lastSimulationReportId)) engine.lastSimulationReportId = null;
  return { id, works, intervals, alertIds: [...alertIds], runIds, summary };
}
