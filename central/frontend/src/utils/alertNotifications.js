export const initialNotices = () => ({ seen: new Map(), pending: [] });
/** Uma atualização de telemetria não deve voltar a interromper o operador. */
export function receiveAlerts(state, alerts) {
  const seen = new Map(state.seen);
  const open = new Set(alerts.filter((a) => !a.resolvedAt).map((a) => a.id));
  const pending = state.pending.filter((n) => open.has(n.id));
  for (const alert of alerts) {
    const known = seen.has(alert.id),
      emergency = alert.status === "emergency";
    const escalated = known && emergency && !seen.get(alert.id);
    if (!alert.resolvedAt && ((!known && !alert.acknowledged) || escalated)) {
      const index = pending.findIndex((n) => n.id === alert.id);
      if (index < 0) pending.push({ id: alert.id, escalated });
      else if (escalated) pending[index] = { id: alert.id, escalated: true };
    }
    seen.set(alert.id, !!seen.get(alert.id) || emergency);
  }
  return { seen, pending };
}
export function nextNotice(state, alerts) {
  const byId = new Map(alerts.map((a) => [a.id, a]));
  const open = state.pending.filter((n) => {
    const a = byId.get(n.id);
    return a && !a.resolvedAt;
  });
  return open.find((n) => byId.get(n.id)?.status === "emergency") ?? open[0];
}
export function dismissNotice(state, id) {
  return { ...state, pending: state.pending.filter((n) => n.id !== id) };
}
