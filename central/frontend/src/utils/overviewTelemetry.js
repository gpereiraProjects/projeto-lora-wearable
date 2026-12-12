// Read-only presentation model. Contact thresholds remain owned by work.js / the dashboard.
const receivedTime = (event) => Date.parse(event?.received_at);

export function overviewIndex(devices, events) {
  const latest = new Map();
  const consider = (event, deviceId = event?.deviceId) => {
    if (!event || !deviceId || (event.deviceId && event.deviceId !== deviceId) || !Number.isFinite(receivedTime(event))) return;
    if (!latest.has(deviceId) || receivedTime(event) > receivedTime(latest.get(deviceId))) latest.set(deviceId, event);
  };
  for (const event of events) consider(event);
  for (const device of devices) consider(device.latest, device.id);
  return { latest };
}

export function elapsedSeconds(timestamp, now) {
  const time = Date.parse(timestamp);
  return Number.isFinite(time) && Number.isFinite(now) ? Math.max(0, Math.floor((now - time) / 1000)) : null;
}

export function duration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const s = Math.floor(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

export function fieldPosition(event, now) {
  const valid = event?.gps_valid === true && Number.isFinite(event.latitude) && Math.abs(event.latitude) <= 90 &&
    Number.isFinite(event.longitude) && Math.abs(event.longitude) <= 180;
  const transportAge = elapsedSeconds(event?.received_at, now);
  const reportedAge = event?.gps_age_s;
  return {
    valid,
    coordinates: valid ? `${event.latitude.toFixed(6)}, ${event.longitude.toFixed(6)}` : "—",
    fix: event?.gps_valid == null ? "Não comunicado" : valid ? "Válido na mensagem" : "Sem fix válido",
    age: valid && Number.isFinite(reportedAge) && reportedAge >= 0 && transportAge != null ? reportedAge + transportAge : null,
  };
}

export function overviewStatus(device, incident, contact) {
  if (incident || device.simulatedEmergencyActive) return { tone: "emergency", label: "Emergência ativa" };
  if (contact === "Contacto em falta" || device.simulation?.paused) return { tone: "warning", label: contact };
  if (contact === "Contacto recebido") return { tone: "confirmed", label: "Contacto confirmado" };
  return { tone: "neutral", label: contact ?? "A aguardar primeiro contacto" };
}

export function fieldHeartRate(device, event) {
  if (!device?.lastSeen && !event?.received_at) return { valid: false, label: "A aguardar dados", note: null };
  const validBpm = (value) => Number.isInteger(value) && value >= 1 && value <= 250;
  if (event?.bpm_valid !== true || !validBpm(event.bpm_mean))
    return { valid: false, label: "Sem leitura válida", note: null };
  const reference = validBpm(event.bpm_reference) ? `Ref. ${event.bpm_reference} BPM · ` : "";
  return { valid: true, label: `${event.bpm_mean} BPM`, note: `${reference}válido na mensagem` };
}
