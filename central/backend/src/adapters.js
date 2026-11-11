import { createHash } from "node:crypto";
import { z } from "zod";
import { devEuiSchema, telemetrySchema } from "./domain/contracts.js";
function packetId(radio) {
  // O mesmo identificador do emissor pode existir noutro protótipo.
  const bytes = createHash("sha256")
    .update(radio.network + ":" + radio.devEui + ":" + radio.eventId)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
const normalizedSchema = z
  .object({
    devEui: devEuiSchema,
    id: z.string().uuid(),
    deviceId: z.string().optional(),
  })
  .passthrough();
/** Apenas para um bridge de confiança autenticado por INGEST_TOKEN. */
export class NormalizedWebhookAdapter {
  decode(payload) {
    const body = normalizedSchema.parse(payload);
    const radio = {
      network: "normalized",
      devEui: body.devEui,
      eventId: body.id,
    };
    return {
      devEui: body.devEui,
      claimedDeviceId: body.deviceId,
      telemetry: telemetrySchema.parse({
        ...body,
        id: packetId(radio),
        deviceId: "unresolved",
        radio,
      }),
    };
  }
}
const chirpstackSchema = z.object({
  deduplicationId: z.string().uuid(),
  time: z.string().datetime(),
  deviceInfo: z.object({
    devEui: devEuiSchema,
    applicationId: z.string().min(1).max(128),
  }),
  fCnt: z.number().int().min(0).max(4294967295),
  fPort: z.number().int().min(1).max(223),
  rxInfo: z.array(z.object({ rssi: z.number().min(-160).max(0) })).min(1),
  object: z.record(z.string(), z.unknown()),
});
/** Formato JSON de uplink ChirpStack v4; o codec deve produzir o contrato das medições. */
export class ChirpStackUplinkAdapter {
  decode(payload) {
    const event = chirpstackSchema.parse(payload);
    if (
      process.env.CHIRPSTACK_APPLICATION_ID &&
      event.deviceInfo.applicationId !== process.env.CHIRPSTACK_APPLICATION_ID
    )
      throw new Error("Aplicação LoRaWAN não autorizada");
    const radio = {
      network: "chirpstack",
      devEui: event.deviceInfo.devEui,
      eventId: event.deduplicationId,
      applicationId: event.deviceInfo.applicationId,
      fCnt: event.fCnt,
      fPort: event.fPort,
    };
    const timestamp = new Date(event.time).toISOString();
    // Identidade, hora, RSSI e UUID vêm do envelope do servidor, nunca do objeto descodificado.
    return {
      devEui: radio.devEui,
      telemetry: telemetrySchema.parse({
        ...event.object,
        id: packetId(radio),
        deviceId: "unresolved",
        timestamp,
        rssi: Math.max(...event.rxInfo.map((rx) => rx.rssi)),
        radio,
      }),
    };
  }
}
/** Futuro transporte MQTT deve passar cada evento up pelo mesmo decoder. */
export class SenseCapMqttAdapter extends ChirpStackUplinkAdapter {}
