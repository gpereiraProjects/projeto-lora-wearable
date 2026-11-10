// TTN > Application > Payload formatters > Uplink > Custom Javascript.
// FPort 2: ensaio GPS + ADXL335 + SEN0213 (24 bytes).
// FPort 1: ensaio GPS + ADXL335 anterior (20 bytes).
function decodeUplink(input) {
  var b = input.bytes;
  var oldPort = input.fPort === 1 && b && b.length === 20;
  var newPort = input.fPort === 2 && b && b.length === 24;
  if (!oldPort && !newPort) {
    return { errors: ["Esperados 20 bytes na porta 1 ou 24 bytes na porta 2"] };
  }

  function i16(i) {
    var value = (b[i] << 8) | b[i + 1];
    return value & 0x8000 ? value - 0x10000 : value;
  }
  function i32(i) {
    return (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3];
  }

  var flags = b[19];
  var gpsValid = (flags & 1) !== 0;
  var formatV1 = (flags & 0x10) !== 0;
  var formatV2 = newPort && (flags & 0x20) !== 0;
  if (newPort && !formatV2) {
    return { errors: ["Falta marca do formato v2 no byte 19"] };
  }
  var ecgFlags = formatV2 ? b[23] : 0;
  return {
    data: {
      payload_format: formatV2 ? "v2_gps_acc_ecg" :
                      formatV1 ? "v1_acc_delta_mg" : "legacy_unversioned",
      gps_valid: gpsValid,
      latitude: gpsValid ? i32(0) / 1000000 : null,
      longitude: gpsValid ? i32(4) / 1000000 : null,
      altitude_m: (flags & 2) ? i16(8) / 10 : null,
      speed_kmh: (flags & 4) ? i16(10) / 100 : null,
      satellites: b[12],
      acc_delta_peak_x_mg: formatV1 || formatV2 ? i16(13) : null,
      acc_delta_peak_y_mg: formatV1 || formatV2 ? i16(15) : null,
      acc_delta_peak_z_mg: formatV1 || formatV2 ? i16(17) : null,
      movement_alert: formatV1 || formatV2 ? (flags & 8) !== 0 : null,
      ecg_adc_raw: (ecgFlags & 1) ? ((b[20] << 8) | b[21]) : null,
      ecg_signal_ok: formatV2 ? (ecgFlags & 2) !== 0 : null,
      ecg_bpm: (ecgFlags & 4) ? b[22] : null
    }
  };
}
