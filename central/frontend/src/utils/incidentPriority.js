export function sortOpenEmergencies(alerts, sourceFor) {
  return alerts
    .filter((alert) => ["manual_sos", "automatic_alarm"].includes(alert.kind) && !alert.resolvedAt)
    .sort((a, b) =>
      Number(Boolean(a.acknowledged)) - Number(Boolean(b.acknowledged)) ||
      Number(sourceFor(a) !== "real") - Number(sourceFor(b) !== "real") ||
      (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0) ||
      String(a.id).localeCompare(String(b.id)),
    );
}

export function elapsedSince(timestamp, now) {
  const start = Date.parse(timestamp);
  if (!Number.isFinite(start)) return "Tempo indisponível";
  const minutes = Math.max(0, Math.floor((now - start) / 60000));
  if (minutes < 1) return "Há menos de 1 min";
  if (minutes < 60) return `Há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `Há ${hours} h ${minutes % 60} min`;
}
