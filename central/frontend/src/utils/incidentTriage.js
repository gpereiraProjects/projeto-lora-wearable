export function filterIncidentQueue(alerts, filters, sourceFor, deviceFor, searchFor = (alert) => `${alert.id ?? ""} ${alert.eventId ?? ""} ${alert.kind ?? ""}`) {
  const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-PT");
  const query = normalize(filters.search ?? "").trim();
  return alerts.filter((alert) => {
    const emergency = alert.kind === "manual_sos" || alert.kind === "automatic_alarm";
    if (filters.urgency === "emergency" && !emergency) return false;
    if (filters.urgency === "overdue" && alert.kind !== "overdue") return false;
    if (filters.source !== "both" && sourceFor(alert) !== filters.source) return false;
    if (filters.device && deviceFor(alert) !== filters.device) return false;
    if (filters.status === "unacknowledged" && alert.acknowledged) return false;
    if (filters.status === "acknowledged" && !alert.acknowledged) return false;
    if (query && !normalize(searchFor(alert)).includes(query)) return false;
    return true;
  });
}

export function prioritizeAcknowledgedIncidents(alerts) {
  return [...alerts].sort((a, b) => Number(Boolean(b.acknowledged)) - Number(Boolean(a.acknowledged)));
}
