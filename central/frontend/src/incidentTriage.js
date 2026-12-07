export function filterIncidentQueue(alerts, filters, sourceFor, deviceFor) {
  return alerts.filter((alert) => {
    const emergency = alert.kind === "manual_sos" || alert.kind === "automatic_alarm";
    if (filters.urgency === "emergency" && !emergency) return false;
    if (filters.urgency === "overdue" && alert.kind !== "overdue") return false;
    if (filters.source !== "both" && sourceFor(alert) !== filters.source) return false;
    if (filters.device && deviceFor(alert) !== filters.device) return false;
    if (filters.status === "unacknowledged" && alert.acknowledged) return false;
    if (filters.status === "acknowledged" && !alert.acknowledged) return false;
    return true;
  });
}
