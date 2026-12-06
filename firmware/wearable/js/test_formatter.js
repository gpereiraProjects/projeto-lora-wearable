const verificar = require("node:assert/strict");
const { decodeUplink: descodificarUplink } = require("./ttn_payload_formatter.js");

const bytes = Array(24).fill(0);
bytes[0] = 1;
bytes[1] = 3;
bytes[2] = 3;
bytes[3] = 7;
bytes[7] = 42;
bytes[8] = 0x65;
bytes[9] = 0xA0;
bytes[10] = 0xBC;
bytes[11] = 0x00;

/**
 * Insere um inteiro de 32 bits no payload sintético em ordem big-endian.
 * @param {number} indice Índice do byte mais significativo no array bytes.
 * @param {number} valor Valor a serializar; operações bitwise mantêm os 32 bits inferiores.
 * @returns {void} Altera bytes in-place.
 * @details Divide o valor em quatro octetos por deslocamento e máscara, do mais
 * significativo para o menos significativo.
 * @usage Helper do teste local para preparar coordenadas, ID e instante antes de chamar
 * decodeUplink(); não faz parte do firmware que corre na ESP32.
 */
function escreverU32(indice, valor) {
  bytes[indice] = (valor >>> 24) & 255;
  bytes[indice + 1] = (valor >>> 16) & 255;
  bytes[indice + 2] = (valor >>> 8) & 255;
  bytes[indice + 3] = valor & 255;
}

escreverU32(12, 38720000);
escreverU32(16, -9140000);
bytes[20] = 78;
bytes[21] = 71;
bytes[22] = 4;
bytes[23] = 7;

const resultado = descodificarUplink({ fPort: 3, bytes }).data;
verificar.equal(resultado.event_type, "cancelled");
verificar.equal(resultado.event_id, 42);
verificar.equal(resultado.fall_detected, true);
verificar.equal(resultado.cardiac_change_detected, true);
verificar.equal(resultado.latitude, 38.72);
verificar.equal(resultado.longitude, -9.14);
verificar.equal(resultado.bpm_mean, 78);
verificar.equal(resultado.cancel_elapsed_s, 7);

const flagsDesligadas = bytes.slice();
flagsDesligadas[3] = 0;
const dadosInvalidos = descodificarUplink({ fPort: 3, bytes: flagsDesligadas }).data;
verificar.equal(dadosInvalidos.latitude, null);
verificar.equal(dadosInvalidos.bpm_mean, null);
verificar.equal(dadosInvalidos.event_time_utc, null);

const sosManual = bytes.slice();
sosManual[1] = 1;
sosManual[2] = 0;
sosManual[23] = 0;
verificar.equal(descodificarUplink({ fPort: 3, bytes: sosManual }).data.manual_sos, true);

const alarmeAutomatico = bytes.slice();
alarmeAutomatico[1] = 2;
alarmeAutomatico[23] = 0;
verificar.equal(
  descodificarUplink({ fPort: 3, bytes: alarmeAutomatico }).data.event_type,
  "automatic_alarm"
);

const sinalPeriodico = bytes.slice();
sinalPeriodico[1] = 4;
sinalPeriodico[2] = 0;
sinalPeriodico[4] = sinalPeriodico[5] = sinalPeriodico[6] = sinalPeriodico[7] = 0;
verificar.equal(
  descodificarUplink({ fPort: 3, bytes: sinalPeriodico }).data.event_id,
  null
);

verificar.ok(descodificarUplink({ fPort: 2, bytes }).errors);
verificar.ok(descodificarUplink({ fPort: 3, bytes: bytes.slice(1) }).errors);

const flagsInvalidas = bytes.slice();
flagsInvalidas[3] = 0x80;
verificar.ok(descodificarUplink({ fPort: 3, bytes: flagsInvalidas }).errors);

const confirmacaoReset = sosManual.slice();
confirmacaoReset[1] = 5;
const reset = descodificarUplink({ fPort: 3, bytes: confirmacaoReset }).data;
verificar.equal(reset.event_type, "reset_normal");
verificar.equal(reset.event_id, 42);
verificar.equal(reset.manual_sos, false);
verificar.equal(reset.fall_detected, false);
verificar.equal(reset.cardiac_change_detected, false);
verificar.equal(reset.cancel_elapsed_s, null);

// Referencia ainda a zero: o firmware desliga TODO o grupo BPM, preservando o SOS.
const sosSemReferencia = sosManual.slice();
sosSemReferencia[3] &= ~2;
sosSemReferencia[20] = sosSemReferencia[21] = 0;
const sosSeguro = descodificarUplink({ fPort: 3, bytes: sosSemReferencia }).data;
verificar.equal(sosSeguro.manual_sos, true);
verificar.equal(sosSeguro.event_id, 42);
verificar.equal(sosSeguro.bpm_valid, false);
verificar.equal(sosSeguro.bpm_mean, null);
verificar.equal(sosSeguro.bpm_reference, null);

// Ler o contrato real sem alterar o backend. Uma referencia zero com flag valida
// deve continuar a ser rejeitada; o firmware e que tem de evitar esse payload.
async function verificarContratoBackend() {
  const { wearableEventSchema } = await import("../../../central/backend/src/wearable.js");
  const envelope = {
    source: "real", deviceId: "teste-firmware", devEui: "0123456789ABCDEF",
    received_at: "2026-12-06T12:00:00Z"
  };
  verificar.equal(wearableEventSchema.safeParse({ ...envelope, ...sosSeguro }).success, true);
  verificar.equal(wearableEventSchema.safeParse({ ...envelope, ...reset }).success, true);
  const incoerente = { ...sosSeguro, bpm_valid: true, bpm_mean: 78, bpm_reference: 0 };
  verificar.equal(wearableEventSchema.safeParse({ ...envelope, ...incoerente }).success, false);
  console.log("Formatter FPort 3 + schema backend (tipo 5 e SOS sem referencia): OK");
}
verificarContratoBackend().catch((erro) => { console.error(erro); process.exitCode = 1; });
