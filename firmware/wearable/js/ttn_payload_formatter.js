// TTN > Payload formatters > Uplink > Custom Javascript. Formato FPort 3, v1.

/**
 * Valida e descodifica um uplink do wearable recebido na TTN.
 * @param {Object} entrada Objeto de uplink da TTN; requer fPort e bytes.
 * @returns {{data: Object}|{errors: string[]}} Campos descodificados em data, ou erros
 * quando a porta, o comprimento, a versão ou os campos de controlo não forem válidos.
 * @details Exige FPort 3, versão 1 e exatamente 24 bytes; valida tipo, causa e bits
 * reservados. Lê inteiros big-endian, converte coordenadas de micrograus para graus,
 * traduz códigos de evento e aplica flags de validade para representar dados ausentes
 * como null. Converte timestamp Unix em ISO UTC.
 * @usage É chamada pela TTN como formatter de uplink e exportada por CommonJS para os
 * testes locais de js/test_formatter.js.
 */
function decodeUplink(entrada) {
  var bytes = entrada.bytes;
  if (entrada.fPort !== 3 || !bytes || bytes.length !== 24 || bytes[0] !== 1) {
    return { errors: ["Esperados 24 bytes, versao 1, na porta 3"] };
  }

  if (bytes[1] < 1 || bytes[1] > 5 || bytes[2] > 3 || (bytes[3] & 0xF8)) {
    return { errors: ["Tipo, causa ou flags invalidos"] };
  }

  /**
   * Lê um inteiro sem sinal de 32 bits a partir do payload.
   * @param {number} indice Índice do byte mais significativo; os quatro bytes têm de existir.
   * @returns {number} Inteiro entre 0 e 2^32-1.
   * @details Combina quatro bytes big-endian em aritmética JavaScript e aplica >>> 0 para
   * forçar representação sem sinal.
   * @usage Helper local de decodeUplink para ID de evento e instante UTC.
   */
  function lerU32(indice) {
    return (
      bytes[indice] * 0x1000000 +
      (bytes[indice + 1] << 16) +
      (bytes[indice + 2] << 8) +
      bytes[indice + 3]
    ) >>> 0;
  }

  /**
   * Lê um inteiro com sinal de 32 bits a partir do payload.
   * @param {number} indice Índice do byte mais significativo; os quatro bytes têm de existir.
   * @returns {number} Inteiro em complemento de dois entre -2^31 e 2^31-1.
   * @details Usa operações bitwise que interpretam o bit mais significativo como sinal.
   * @usage Helper local de decodeUplink para latitude/longitude em micrograus.
   */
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
    "heartbeat",
    "reset_normal"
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
