import { PAYLOAD_VERSION, UPLINK_PAYLOAD_BYTES, UPLINK_FPORT, EVENT_CODES, EVENT_TYPES } from "./protocol.js";
import { devEuiSchema } from "../domain/contracts.js";

function readU32(bytes, offset) {
  return ((bytes[offset] * 0x1000000) + (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) + bytes[offset + 3]) >>> 0;
}

function readI32(bytes, offset) {
  return (bytes[offset] << 24) | (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) | bytes[offset + 3];
}

export function decodeTtnWearableUplink(event) {
  const devEui = devEuiSchema.parse(event?.end_device_ids?.dev_eui);
  const uplink = event?.uplink_message;
  const bytes = Buffer.from(uplink?.frm_payload ?? "", "base64");
  if (uplink?.f_port !== UPLINK_FPORT || bytes.length !== UPLINK_PAYLOAD_BYTES || bytes[0] !== PAYLOAD_VERSION)
    throw new Error("Uplink TTN inválido: esperados 24 bytes da versão 1 no FPort 3");
  if (bytes[1] < EVENT_CODES.manual_sos || bytes[1] > EVENT_CODES.reset_normal || bytes[2] > 3 || (bytes[3] & 0xf8))
    throw new Error("Payload FPort 3 contém tipo, causa ou flags inválidos");

  const gpsValid = (bytes[3] & 1) !== 0;
  const bpmValid = (bytes[3] & 2) !== 0;
  const timeValid = (bytes[3] & 4) !== 0;
  const eventId = readU32(bytes, 4);
  const eventSeconds = readU32(bytes, 8);
  const receivedAt = new Date(event.received_at ?? Date.now()).toISOString();
  return {
    source: "real",
    deviceId: "unresolved",
    devEui,
    payload_version: PAYLOAD_VERSION,
    event_type: EVENT_TYPES[bytes[1]],
    event_id: eventId === 0 ? null : eventId,
    manual_sos: bytes[1] === EVENT_CODES.manual_sos,
    fall_detected: (bytes[2] & 1) !== 0,
    cardiac_change_detected: (bytes[2] & 2) !== 0,
    bpm_valid: bpmValid,
    bpm_mean: bpmValid ? bytes[20] : null,
    bpm_reference: bpmValid ? bytes[21] : null,
    gps_valid: gpsValid,
    latitude: gpsValid ? readI32(bytes, 12) / 1_000_000 : null,
    longitude: gpsValid ? readI32(bytes, 16) / 1_000_000 : null,
    gps_age_s: gpsValid ? bytes[22] : null,
    event_time_utc: timeValid && eventSeconds ? new Date(eventSeconds * 1000).toISOString() : null,
    received_at: receivedAt,
    cancel_elapsed_s: bytes[1] === EVENT_CODES.cancelled ? bytes[23] : null,
  };
}
