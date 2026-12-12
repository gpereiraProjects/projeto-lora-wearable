export const PORTUGAL_BOUNDS = [[36.95, -9.55], [42.15, -6.15]];

export function mapPositions(devices, events) {
  const latest = new Map();
  for (const event of events) {
    const previous = latest.get(event.deviceId);
    if (!previous || Date.parse(event.received_at) > Date.parse(previous.received_at)) latest.set(event.deviceId, event);
  }
  return devices.flatMap((device) => {
    const event = latest.get(device.id);
    return event?.gps_valid && Number.isFinite(event.latitude) && Math.abs(event.latitude) <= 90 &&
      Number.isFinite(event.longitude) && Math.abs(event.longitude) <= 180
      ? [{ device, point: [event.latitude, event.longitude] }] : [];
  });
}

// Repeated heartbeats at identical coordinates must not undo an operator's pan/zoom.
export function mapViewPlan(previous, positions, focusId, focusRequest) {
  const key = JSON.stringify(positions.map(({ device, point }) => [device.id, ...point]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  const state = { key, focusId, focusRequest };
  const changed = !previous || previous.key !== key;
  const selectionChanged = !previous || previous.focusId !== focusId || previous.focusRequest !== focusRequest;
  const focused = positions.find(({ device }) => device.id === focusId);
  if (focused && (changed || selectionChanged)) return { state, target: { kind: "point", point: focused.point } };
  if (!changed) return { state, target: null };
  if (!positions.length) return { state, target: { kind: "portugal" } };
  if (positions.length === 1) return { state, target: { kind: "point", point: positions[0].point } };
  return { state, target: { kind: "bounds", points: positions.map(({ point }) => point) } };
}
