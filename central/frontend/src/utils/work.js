import { POSITION_FRESHNESS_MS } from "./domain.js";

export function parseWorkLocation({ latitude, longitude }) {
  const lat = latitude.trim().replace(",", ".");
  const lon = longitude.trim().replace(",", ".");
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (!decimal.test(lat) || !decimal.test(lon)) return null;
  const point = { latitude: Number(lat), longitude: Number(lon) };
  return Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180 ? point : null;
}

export function formatWorkLocation(point) {
  return `${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`;
}

export function taskName(tasks, id) {
  return tasks.find((task) => task.id === id)?.name ?? id;
}

export function workPosition(work, device, now = Date.now()) {
  const position = device?.lastGpsFix ?? work.associationPosition;
  if (position) {
    const receivedAt = position.received_at ?? position.capturedAt;
    const age = now - Date.parse(receivedAt) + (position.gps_age_s ?? 0) * 1000;
    return {
      point: position,
      label: (device?.source ?? work.deviceSource) === "simulated" ? "Localização simulada" : "Localização real",
      receivedAt,
      lastKnown: device?.gpsReport?.valid === false || device?.gpsReport?.fix === false || age > POSITION_FRESHNESS_MS,
    };
  }
  return { point: work.plannedLocation, label: "Localização introduzida" };
}

export function remainingTime(deadline, now) {
  const end = Date.parse(deadline);
  if (!Number.isFinite(end)) return "—";
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0")).join(":");
}

export function wearableAssociation(work, device) {
  if (work?.deviceId) {
    return { label: "Wearable associado", detail: device?.name ?? work.deviceId };
  }
  if (work?.associationStatus === "ambiguous") {
    return {
      label: "Wearable não associado",
      detail: "Associação ambígua. A aguardar a atribuição do wearable pelo operador.",
    };
  }
  return {
    label: "Wearable não associado",
    detail: work ? "A aguardar um heartbeat com GPS válido perto do local marcado." : "A associação começa após iniciares o trabalho.",
  };
}

export function wearableContact(lastSeen, contactMissingMinutes, now) {
  const received = Date.parse(lastSeen);
  if (!Number.isFinite(received)) return "waiting";
  return now - received > contactMissingMinutes * 60_000 ? "missing" : "recent";
}

export function wearableEcg(work, telemetry, contactMissingMinutes, now) {
  if (!work.deviceId) return { status: "waiting" };
  const associatedAt = Date.parse(work.deviceAssociatedAt ?? work.startedAt);
  const reading = telemetry
    .filter((event) => event.deviceId === work.deviceId &&
      ["heartbeat", "manual_sos", "automatic_alarm", "reset_normal"].includes(event.event_type) &&
      Number.isFinite(Date.parse(event.received_at)) && Date.parse(event.received_at) >= associatedAt)
    .reduce((latest, event) => !latest || Date.parse(event.received_at) > Date.parse(latest.received_at) ? event : latest, null);
  if (!reading) return { status: "waiting" };
  const status = now - Date.parse(reading.received_at) > contactMissingMinutes * 60_000
    ? "stale" : reading.bpm_valid === true ? "valid" : "invalid";
  return { status, receivedAt: reading.received_at, bpm: reading.bpm_valid ? reading.bpm_mean : null };
}
