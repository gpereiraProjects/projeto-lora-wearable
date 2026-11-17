// TTN > Payload formatters > Uplink > Custom Javascript. Formato FPort 3, v1.

// Valida e descodifica um uplink do wearable em campos para a aplicação.
// O nome decodeUplink e as chaves devolvidas pertencem ao contrato da TTN.
function decodeUplink(entrada) {
  var bytes = entrada.bytes;
  if (entrada.fPort !== 3 || !bytes || bytes.length !== 24 || bytes[0] !== 1) {
    return { errors: ["Esperados 24 bytes, versao 1, na porta 3"] };
  }

  if (bytes[1] < 1 || bytes[1] > 4 || bytes[2] > 3 || (bytes[3] & 0xF8)) {
    return { errors: ["Tipo, causa ou flags invalidos"] };
  }

  // Lê um inteiro sem sinal de 32 bits em ordem big-endian.
  function lerU32(indice) {
    return (
      bytes[indice] * 0x1000000 +
      (bytes[indice + 1] << 16) +
      (bytes[indice + 2] << 8) +
      bytes[indice + 3]
    ) >>> 0;
  }

  // Lê um inteiro com sinal de 32 bits em ordem big-endian.
  function lerI32(indice) {
    return (
      (bytes[indice] << 24) |
      (bytes[indice + 1] << 16) |
      (bytes[indice + 2] << 8) |
      bytes[indice + 3]
    );
  }

  var gpsValido = (bytes[3] & 1) !== 0;
  var bpmValido = (bytes[3] & 2) !== 0;
  var horaValida = (bytes[3] & 4) !== 0;
  var nomesEventos = [
    null,
    "manual_sos",
    "automatic_alarm",
    "cancelled",
    "heartbeat"
  ];
  var identificador = lerU32(4);
  var instanteUtc = lerU32(8);

  return {
    data: {
      payload_version: 1,
      event_type: nomesEventos[bytes[1]],
      event_id: identificador === 0 ? null : identificador,
      fall_detected: (bytes[2] & 1) !== 0,
      cardiac_change_detected: (bytes[2] & 2) !== 0,
      manual_sos: bytes[1] === 1,
      gps_valid: gpsValido,
      latitude: gpsValido ? lerI32(12) / 1000000 : null,
      longitude: gpsValido ? lerI32(16) / 1000000 : null,
      gps_age_s: gpsValido ? bytes[22] : null,
      bpm_valid: bpmValido,
      bpm_mean: bpmValido ? bytes[20] : null,
      bpm_reference: bpmValido ? bytes[21] : null,
      event_time_utc:
        horaValida && instanteUtc
          ? new Date(instanteUtc * 1000).toISOString()
          : null,
      cancel_elapsed_s: bytes[1] === 3 ? bytes[23] : null
    }
  };
}

if (typeof module !== "undefined") {
  module.exports = { decodeUplink };
}
