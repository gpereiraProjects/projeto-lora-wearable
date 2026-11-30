import { createHash } from "node:crypto";
import { z } from "zod";
import { devEuiSchema } from "./domain/contracts.js";

export const HEARTBEAT_MS = 5 * 60_000;

export const wearableEventSchema = z.object({
  source: z.enum(["real", "simulated"]),
  deviceId: z.string().min(1).max(64),
  devEui: devEuiSchema.nullable().default(null),
  payload_version: z.literal(1),
  event_type: z.enum(["manual_sos", "automatic_alarm", "cancelled", "heartbeat", "reset_normal"]),
  event_id: z.number().int().min(1).max(4294967295).nullable(),
  manual_sos: z.boolean(),
  fall_detected: z.boolean(),
  cardiac_change_detected: z.boolean(),
  bpm_valid: z.boolean(),
  bpm_mean: z.number().int().min(1).max(250).nullable(),
  bpm_reference: z.number().int().min(1).max(250).nullable(),
  gps_valid: z.boolean(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  gps_age_s: z.number().int().min(0).max(255).nullable(),
  event_time_utc: z.string().datetime({ offset: true }).nullable(),
  received_at: z.string().datetime({ offset: true }),
  cancel_elapsed_s: z.number().int().min(0).max(255).nullable(),
}).strict().superRefine((e, ctx) => {
  const issue = (path, message) => ctx.addIssue({ code: "custom", path: [path], message });
  if (e.source === "real" && !e.devEui) issue("devEui", "DevEUI obrigatório no evento real");
  if (e.source === "simulated" && e.devEui) issue("devEui", "Evento simulado não usa DevEUI");
  if ((e.event_type === "heartbeat") !== (e.event_id === null)) issue("event_id", "Heartbeat usa ID zero; os restantes eventos exigem ID");
  if (e.manual_sos !== (e.event_type === "manual_sos")) issue("manual_sos", "Flag SOS incoerente");
  if (e.event_type === "manual_sos" || e.event_type === "heartbeat" || e.event_type === "reset_normal") {
    if (e.fall_detected || e.cardiac_change_detected) issue("fall_detected", "Este tipo não tem causa automática");
  }
  if (e.event_type === "automatic_alarm" && !e.fall_detected && !e.cardiac_change_detected) issue("fall_detected", "Indica uma causa automática");
  if (e.bpm_valid ? (e.bpm_mean === null || e.bpm_reference === null) : (e.bpm_mean !== null || e.bpm_reference !== null)) issue("bpm_valid", "BPM e validade incoerentes");
  if (e.gps_valid ? (e.latitude === null || e.longitude === null || e.gps_age_s === null) : (e.latitude !== null || e.longitude !== null || e.gps_age_s !== null)) issue("gps_valid", "GPS e validade incoerentes");
  if ((e.event_type === "cancelled") !== (e.cancel_elapsed_s !== null)) issue("cancel_elapsed_s", "Tempo de cancelamento incoerente");
});

export function eventKey(e) {
  if (e.event_type === "heartbeat") return null;
  return `${e.source}:${e.devEui ?? e.deviceId}:${e.event_id}:${e.event_type}`;
}

export function eventUuid(e) {
  const key = eventKey(e);
  if (!key) return null;
  const bytes = createHash("sha256").update(key).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const simulationConfigSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  gps_valid: z.boolean(),
  bpm_valid: z.boolean(),
  bpm_mean: z.number().int().min(1).max(250),
  bpm_reference: z.number().int().min(1).max(250),
  utc_valid: z.boolean(),
  paused: z.boolean(),
  accelerometerAvailable: z.boolean().default(true),
}).strict();

export const simulationEventSchema = z.object({
  event_type: z.enum(["manual_sos", "automatic_alarm", "cancelled", "heartbeat"]),
  fall_detected: z.boolean().optional(),
  cardiac_change_detected: z.boolean().optional(),
  cancel_elapsed_s: z.number().int().min(0).max(7).optional(),
}).strict();
