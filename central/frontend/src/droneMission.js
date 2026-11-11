export function distanceMeters(origin, destination) {
  if (!origin || !destination) return null;
  const valid = p => Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 && Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180;
  if (!valid(origin) || !valid(destination)) return null;
  const rad = x => x * Math.PI / 180;
  const a = Math.sin(rad(destination.latitude - origin.latitude) / 2) ** 2 + Math.cos(rad(origin.latitude)) * Math.cos(rad(destination.latitude)) * Math.sin(rad(destination.longitude - origin.longitude) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, a)));
}
