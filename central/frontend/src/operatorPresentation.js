import { eventLabels } from "./eventLabels.js";
import { fieldHeartRate } from "./overviewTelemetry.js";

export function compactSimId(id) {
  const value = String(id ?? "");
  const match = /^SIM-[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}-([a-z]?\d+)$/i.exec(value);
  return match ? `SIM-…-${match[1]}` : value;
}

const dateOnly = new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric" });
const timeOnly = new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const asDate = (value) => value && Number.isFinite(Date.parse(value)) ? new Date(value) : null;
export function shortDateTime(value) {
  const date = asDate(value);
  return date ? `${dateOnly.format(date)}, ${timeOnly.format(date)}` : "—";
}
export function workDateRange(start, end) {
  const a = asDate(start), b = asDate(end);
  if (!a || !b) return `${shortDateTime(start)} → ${shortDateTime(end)}`;
  return dateOnly.format(a) === dateOnly.format(b)
    ? `${dateOnly.format(a)} · ${timeOnly.format(a)} → ${timeOnly.format(b)}`
    : `${shortDateTime(start)} → ${shortDateTime(end)}`;
}

export function eventCauses(event) {
  return [event.fall_detected && "Possível queda", event.cardiac_change_detected && "Possível alteração cardíaca",
    event.event_type === "cancelled" && Number.isFinite(event.cancel_elapsed_s) && `Cancelado após ${event.cancel_elapsed_s} s`,
  ].filter(Boolean).join(" · ");
}
export function eventHeartRateLine(event) {
  if (!fieldHeartRate(null, event).valid) return null;
  const reference = Number.isInteger(event.bpm_reference) && event.bpm_reference >= 1 && event.bpm_reference <= 250;
  return `BPM: ${event.bpm_mean}${reference ? ` · referência ${event.bpm_reference}` : ""}`;
}

const searchable = (value) => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-PT");
export function operatorListPage(records, { query = "", page = 1, limit }, text) {
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean);
  const matched = terms.length ? records.filter((record) => {
    const value = searchable(text(record));
    return terms.every((term) => value.includes(term));
  }) : records;
  const size = Number.isInteger(limit) && limit > 0 ? limit : 12;
  const pages = Math.max(1, Math.ceil(matched.length / size));
  const current = Math.max(1, Math.min(Number.isInteger(page) ? page : 1, pages));
  return { items: matched.slice((current - 1) * size, current * size), total: matched.length, page: current, pages };
}

export function telloDestinationLabel(incident, { technicians = new Map(), sessions = new Map(), devices = new Map() } = {}) {
  const work = sessions.get(incident.sessionId);
  const name = technicians.get(incident.technicianId ?? work?.technicianId)?.name ??
    devices.get(incident.deviceId ?? work?.deviceId)?.name ?? "Sem técnico associado";
  const site = incident.site ?? work?.site ?? "Local indisponível";
  const date = asDate(incident.createdAt);
  return `${name} · ${site} · ${eventLabels[incident.kind] ?? "Ocorrência"}${date ? ` (${timeOnly.format(date)})` : ""}`;
}

export const compactFieldMarkers = (count, zoom) => count > 30 && zoom < 10;
