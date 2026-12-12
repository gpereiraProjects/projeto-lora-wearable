// Wearable binary contract v1. Keep radio ports and event codes in one place.
export const PAYLOAD_VERSION = 1;
export const UPLINK_PAYLOAD_BYTES = 24;
export const UPLINK_FPORT = 3;
export const DOWNLINK_FPORT = 4;
export const EVENT_CODES = Object.freeze({
  manual_sos: 1,
  automatic_alarm: 2,
  cancelled: 3,
  heartbeat: 4,
  reset_normal: 5,
});
export const EVENT_NAMES = Object.freeze(Object.keys(EVENT_CODES));
export const EVENT_TYPES = Object.freeze([null, ...EVENT_NAMES]);
