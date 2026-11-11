// Modelo de apresentação. A API valida as mensagens em backend/src/domain/contracts.js.
export const taskLabels = {
  height: "Trabalho em altura",
  ground: "Instalação / manutenção ao nível do solo",
  confined: "Espaço confinado",
  travel: "Deslocação",
};

export const profiles = {
  height: {
    inactivitySeconds: 120,
    confirmationSeconds: 30,
    heartRateLimit: 160,
  },
  ground: {
    inactivitySeconds: 300,
    confirmationSeconds: 60,
    heartRateLimit: 150,
  },
  confined: {
    inactivitySeconds: 120,
    confirmationSeconds: 30,
    heartRateLimit: 150,
  },
  travel: {
    inactivitySeconds: 600,
    confirmationSeconds: 60,
    heartRateLimit: 160,
  },
};

export const faults = [
  "fall",
  "sos",
  "immobility",
  "high-heart-rate",
  "low-battery",
  "offline",
  "gps-no-fix",
];

export const faultLabels = {
  fall: "Possível queda",
  sos: "Pedido SOS",
  immobility: "Imobilidade prolongada",
  "high-heart-rate": "Frequência cardíaca elevada",
  "low-battery": "Bateria baixa",
  offline: "Perda de acompanhamento",
  "gps-no-fix": "GPS sem posição válida",
  overdue: "Duração prevista ultrapassada",
};

export const POSITION_FRESHNESS_MS = 5 * 60 * 1000;

export function selectPosition(device, now = Date.now()) {
  const gps =
    device?.lastGpsFix ?? (device?.latest?.gps?.fix ? device.latest.gps : null);
  const report = device?.gpsReport ?? device?.latest?.gps;
  if (!gps || Date.parse(gps.capturedAt) > now + 60000) return null;
  return {
    source: "device",
    latitude: gps.latitude,
    longitude: gps.longitude,
    accuracy: gps.accuracy ?? null,
    ...(gps.altitude !== undefined ? { altitude: gps.altitude } : {}),
    capturedAt: gps.capturedAt,
    historical:
      report?.fix === false ||
      now - Date.parse(gps.capturedAt) > POSITION_FRESHNESS_MS,
  };
}
