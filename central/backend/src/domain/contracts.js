import { z } from "zod";
export const taskLabels = {
  height: "Trabalho em altura",
  ground: "Instalação / manutenção ao nível do solo",
  confined: "Espaço confinado",
  travel: "Deslocação",
};
export const taskSchema = z.string().min(1).max(64);
export const createTaskSchema = z.object({ name: z.string().trim().min(1).max(100) }).strict();
// Parâmetros de demonstração, ainda sem calibração com o dispositivo real.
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
// Sem fix não há coordenadas. Precisão/altitude desconhecidas nunca são inventadas.
export const gpsSchema = z.discriminatedUnion("fix", [
  z.object({
    fix: z.literal(true),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    capturedAt: z.string().datetime(),
    accuracy: z.number().nonnegative().nullable().default(null),
    altitude: z.number().finite().nullable().optional(),
    satellites: z.number().int().nonnegative().optional(),
  }),
  z
    .object({
      fix: z.literal(false),
      capturedAt: z.string().datetime(),
      satellites: z.number().int().nonnegative().optional(),
    })
    .strict(),
]);
export const devEuiSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[:-]/g, "").toUpperCase())
  .pipe(
    z
      .string()
      .regex(/^[0-9A-F]{16}$/, "DevEUI deve conter 16 caracteres hexadecimais"),
  );
export const radioSchema = z.object({
  network: z.enum(["normalized", "chirpstack"]),
  devEui: devEuiSchema,
  eventId: z.string().min(1).max(128),
  applicationId: z.string().min(1).max(128).optional(),
  fCnt: z.number().int().min(0).max(4294967295).optional(),
  fPort: z.number().int().min(1).max(223).optional(),
});
export const telemetrySchema = z
  .object({
    id: z.string().uuid(),
    deviceId: z.string().min(1).max(64),
    timestamp: z.string().datetime(),
    heartRate: z.number().min(0).max(250).nullable().default(null),
    heartRateQuality: z.enum(["valid", "poor", "unknown"]).default("unknown"),
    temperature: z.number().min(-40).max(85).nullable().optional(),
    battery: z.number().min(0).max(100).nullable().default(null),
    rssi: z.number().min(-160).max(0),
    acceleration: z
      .object({
        x: z.number().min(-3).max(3),
        y: z.number().min(-3).max(3),
        z: z.number().min(-3).max(3),
      })
      .optional(),
    gps: gpsSchema.optional(),
    radio: radioSchema.optional(),
    immobileSeconds: z.number().min(0).max(86400).default(0),
    fall: z.boolean().default(false),
    sos: z.boolean().default(false),
    iAmOk: z.boolean().default(false),
  })
  .superRefine((t, ctx) => {
    if (t.gps && Date.parse(t.gps.capturedAt) > Date.parse(t.timestamp) + 60000)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["gps", "capturedAt"],
        message: "Hora GPS posterior ao uplink em mais de 60 segundos",
      });
  });
export const deviceInputSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9-]{1,64}$/),
    name: z.string().trim().min(1).max(80),
    source: z.enum(["simulated", "real"]),
    devEui: devEuiSchema.nullable().optional(),
    ttnDeviceId: z.string().regex(/^[a-z0-9][a-z0-9-]{1,34}[a-z0-9]$/).nullable().optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.source === "real" && !d.devEui)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["devEui"],
        message: "O DevEUI é obrigatório para wearables reais",
      });
    if (d.source === "simulated" && d.devEui)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["devEui"],
        message: "Dispositivos simulados não usam DevEUI real",
      });
    if (d.source === "simulated" && d.ttnDeviceId)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ttnDeviceId"],
        message: "Dispositivos simulados não usam ID TTN",
      });
  });
export const bindDeviceSchema = z.object({
  devEui: devEuiSchema,
  ttnDeviceId: z.string().regex(/^[a-z0-9][a-z0-9-]{1,34}[a-z0-9]$/).optional(),
}).strict();
export const bindTtnDeviceSchema = z.object({
  ttnDeviceId: z.string().regex(/^[a-z0-9][a-z0-9-]{1,34}[a-z0-9]$/),
}).strict();
export const assignDeviceSchema = z
  .object({ deviceId: z.string().min(1).nullable() })
  .strict();
export const POSITION_FRESHNESS_MS = 5 * 60 * 1000;
/** Apenas GPS do dispositivo. Sem fix recente, conserva a última posição como histórica. */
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
export const scenarioSchema = z.object({
  deviceIds: z.array(z.string()).min(1).max(100),
  faults: z.array(z.enum(faults)).max(7),
});
export const startSessionSchema = z
  .object({
    operationId: z.string().uuid(),
    occurredAt: z.string().datetime().optional(),
    task: taskSchema,
    site: z.string().trim().min(1).max(160),
    durationMinutes: z.number().int().min(1).max(1440),
    plannedLocation: z.object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    }).strict().optional(),
    deviceSource: z.enum(["real", "simulated"]).optional(),
  })
  .strict();
export const sessionActionSchema = z
  .object({
    operationId: z.string().uuid(),
    expectedVersion: z.number().int().min(1),
    action: z.enum(["task", "extend", "finish"]),
    task: taskSchema.optional(),
    minutes: z.number().int().min(1).max(1440).optional(),
  })
  .strict();
export const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(200),
});
export const createAccountSchema = z.object({
  role: z.enum(["operator", "technician"]),
  name: z.string().trim().min(1, "Indica o nome.").max(120, "O nome pode ter até 120 caracteres."),
  email: z.string().trim().toLowerCase()
    .email("Indica um email válido.").max(120, "O email pode ter até 120 caracteres.")
    .refine((email) => !email.endsWith("@guardian.invalid"), "Este domínio está reservado para a simulação."),
  password: z.string().min(12, "Usa uma palavra-passe com pelo menos 12 caracteres.")
    .max(200, "A palavra-passe pode ter até 200 caracteres."),
}).strict();
export const createTechnicianSchema = createAccountSchema.omit({ role: true });

export const closeIncidentSchema = z.object({
  outcome: z.string().trim().min(5).max(1000),
});
