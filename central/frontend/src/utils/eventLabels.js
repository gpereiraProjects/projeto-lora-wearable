export const eventLabels = {
  manual_sos: "SOS manual",
  automatic_alarm: "Alarme automático",
  cancelled: "Cancelado",
  heartbeat: "Heartbeat",
  reset_normal: "Confirmação RESET_NORMAL",
};

export function mqttEventLabel(entry) {
  const label = Object.hasOwn(eventLabels, entry?.event_type) ? eventLabels[entry.event_type] : null;
  if (!label) return "—";
  return entry.event_id != null ? `${label} · #${entry.event_id}` : label;
}
