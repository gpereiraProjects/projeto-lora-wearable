// Use elapsed time since the server snapshot, avoiding dependency on the PC clock.
export function gpsDroneView(drone, elapsedMs, connected) {
  const now = Date.parse(drone.serverTime) + Math.max(0, elapsedMs);
  const age = drone.lastSeen ? now - Date.parse(drone.lastSeen) : Infinity;
  return {
    state: connected ? (age >= 0 && age < 10000 ? "online" : "offline") : "unknown",
    fresh: connected && age >= 0 && age < 10000 && !!drone.latest?.fix && age + drone.latest.fixAgeMs <= 5000 &&
      (!drone.latest.gpsTimestamp || Math.abs(now - Date.parse(drone.latest.gpsTimestamp)) <= 5000),
  };
}
