export function identityAction(uplink, devices) {
  if (!uplink || !["identity-mismatch", "invalid-dev-eui", "unknown-device"].includes(uplink.reason)) return null;
  const normalize = (value) => String(value ?? "").replace(/[\s:-]/g, "").toUpperCase();
  const device = devices.find((item) => item.source === "real" && uplink.devEui && normalize(item.devEui) === normalize(uplink.devEui))
    ?? devices.find((item) => item.source === "real" && uplink.ttnDeviceId && item.ttnDeviceId === uplink.ttnDeviceId);
  return { deviceId: device?.id ?? null, devEui: uplink.devEui || device?.devEui || "", label: device ? `Editar identidade de ${device.name}` : "Registar dispositivo real" };
}
