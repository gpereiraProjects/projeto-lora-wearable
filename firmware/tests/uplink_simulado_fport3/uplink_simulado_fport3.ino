#include <Arduino.h>
#include <Preferences.h>
#include <RadioLib.h>
#include <SPI.h>

#include <cstring>

#include "credentials.h"

// Ensaio isolado: todos os valores do payload sao ficticios.
// A pinagem segue a LILYGO LoRa32/T3 V1.3 com SX1276.
constexpr int PINO_SCK = 5;
constexpr int PINO_MISO = 19;
constexpr int PINO_MOSI = 27;
constexpr int PINO_CS = 18;
constexpr int PINO_DIO0 = 26;
constexpr int PINO_RESET = 14;
constexpr int PINO_DIO1 = 33;

constexpr uint8_t PORTA_APLICACAO = 3;
constexpr size_t COMPRIMENTO_PAYLOAD = 24;
constexpr uint8_t TOTAL_CENARIOS = 4;
constexpr uint32_t INTERVALO_ENVIOS_MS = 60000;
constexpr int32_t LATITUDE_FICTICIA_E6 = 38722300;
constexpr int32_t LONGITUDE_FICTICIA_E6 = -9139300;

SX1276 radio = new Module(PINO_CS, PINO_DIO0, PINO_RESET, PINO_DIO1);
const LoRaWANBand_t regiao = EU868;
LoRaWANNode noLoRaWAN(&radio, &regiao, 0);

uint8_t proximoCenario = 0;
uint32_t ultimoEnvioMs = 0;
bool adesaoConcluida = false;
bool gravacaoPersistenciaOk = true;

// Grava o buffer de nonces sempre que a RadioLib 8 o atualiza.
void guardarPersistencia(uint8_t* dados, size_t tamanho) {
  Preferences preferencias;
  if (!preferencias.begin("lorawan", false)) {
    gravacaoPersistenciaOk = false;
    return;
  }
  gravacaoPersistenciaOk &=
      preferencias.putBytes("persist_v8", dados, tamanho) == tamanho;
  preferencias.end();
}

// Restaura o buffer de nonces guardado para a mesma versao da biblioteca.
void restaurarPersistencia(uint8_t* dados, size_t tamanho) {
  Preferences preferencias;
  if (!preferencias.begin("lorawan", true)) {
    memset(dados, 0, tamanho);
    return;
  }
  size_t lidos = preferencias.getBytes("persist_v8", dados, tamanho);
  preferencias.end();
  if (lidos != tamanho) {
    memset(dados, 0, tamanho);
  }
}

// Grava o estado da sessao para nao reutilizar o contador de uplinks.
void guardarSessao(uint8_t* dados, size_t tamanho) {
  Preferences preferencias;
  if (!preferencias.begin("lorawan", false)) {
    gravacaoPersistenciaOk = false;
    return;
  }
  gravacaoPersistenciaOk &=
      preferencias.putBytes("session_v8", dados, tamanho) == tamanho;
  preferencias.end();
}

// Restaura a sessao, quando existir, com os contadores anteriores.
void restaurarSessao(uint8_t* dados, size_t tamanho) {
  Preferences preferencias;
  if (!preferencias.begin("lorawan", true)) {
    memset(dados, 0, tamanho);
    return;
  }
  size_t lidos = preferencias.getBytes("session_v8", dados, tamanho);
  preferencias.end();
  if (lidos != tamanho) {
    memset(dados, 0, tamanho);
  }
}

// Rejeita dados legados incompativeis e configura a persistencia da RadioLib 8.
bool configurarPersistencia() {
  Preferences preferencias;
  if (!preferencias.begin("lorawan", false)) {
    return false;
  }
  bool legado = preferencias.isKey("nonces");
  bool temPersistencia = preferencias.isKey("persist_v8");
  bool temSessao = preferencias.isKey("session_v8");
  size_t tamanhoPersistencia = temPersistencia ? preferencias.getBytesLength("persist_v8") : 0;
  size_t tamanhoSessao = temSessao ? preferencias.getBytesLength("session_v8") : 0;
  preferencias.end();

  if (legado && !temPersistencia) {
    Serial.println("NVS: nonces da RadioLib antiga; migracao nao automatica. Join bloqueado.");
    return false;
  }
  if ((temPersistencia && tamanhoPersistencia != RADIOLIB_LORAWAN_PERSISTENCE_BUF_SIZE) ||
      (temSessao && (!temPersistencia || tamanhoSessao != RADIOLIB_LORAWAN_SESSION_BUF_SIZE))) {
    Serial.println("NVS: buffer LoRaWAN incompleto; join bloqueado");
    return false;
  }

  noLoRaWAN.setCallbackStorePersistence(guardarPersistencia);
  noLoRaWAN.setCallbackStoreSession(guardarSessao);
  if (temPersistencia) {
    noLoRaWAN.setCallbackRestorePersistence(restaurarPersistencia);
  }
  if (temSessao) {
    noLoRaWAN.setCallbackRestoreSession(restaurarSessao);
  }

  int16_t resultado = noLoRaWAN.loadBuffers();
  if (resultado != RADIOLIB_ERR_NONE) {
    Serial.printf("NVS: restauracao RadioLib falhou: %d; join bloqueado\n", resultado);
    return false;
  }
  Serial.println(temPersistencia ? "NVS: persistencia RadioLib 8 restaurada"
                                 : "NVS: sem persistencia RadioLib 8; usar apenas end device novo");
  return true;
}

// Reserva na NVS um ID de ensaio antes de o colocar num evento.
bool reservarIdentificador(uint32_t& identificador) {
  Preferences preferencias;
  if (!preferencias.begin("simfport3", false)) {
    return false;
  }
  uint32_t anterior = preferencias.getUInt("event", 0xF0000000UL);
  identificador = anterior + 1;
  if (identificador < 0xF0000001UL) {
    identificador = 0xF0000001UL;
  }
  bool guardado = preferencias.putUInt("event", identificador) == sizeof(identificador);
  preferencias.end();
  return guardado;
}

// Codifica um inteiro de 32 bits na ordem big-endian do contrato FPort 3.
void escreverU32(uint8_t* destino, uint32_t valor) {
  destino[0] = valor >> 24;
  destino[1] = valor >> 16;
  destino[2] = valor >> 8;
  destino[3] = valor;
}

// Prepara um dos quatro cenarios artificiais, sem ler sensores.
bool prepararPayload(uint8_t cenario, uint8_t (&bytes)[COMPRIMENTO_PAYLOAD]) {
  memset(bytes, 0, sizeof(bytes));
  bytes[0] = 1;  // Versao do protocolo.
  bytes[3] = 0x03;  // GPS e BPM ficticios; hora UTC do GPS indisponivel.
  escreverU32(bytes + 12, (uint32_t)LATITUDE_FICTICIA_E6);
  escreverU32(bytes + 16, (uint32_t)LONGITUDE_FICTICIA_E6);
  bytes[20] = 72;
  bytes[21] = 70;
  bytes[22] = 2;

  uint32_t identificador = 0;
  switch (cenario) {
    case 0:
      bytes[1] = 4;  // Heartbeat: event_id zero.
      return true;
    case 1:
      bytes[1] = 3;  // Suspeita de queda cancelada.
      bytes[2] = 1;
      bytes[3] = 0x01;  // Cancelamento sem media BPM, como no firmware final.
      bytes[20] = bytes[21] = 0;
      bytes[23] = 3;
      break;
    case 2:
      bytes[1] = 2;  // Alarme automatico por possivel queda.
      bytes[2] = 1;
      bytes[20] = 85;
      break;
    case 3:
      bytes[1] = 1;  // SOS manual, sem causa automatica.
      bytes[20] = 78;
      break;
    default:
      return false;
  }

  if (!reservarIdentificador(identificador)) {
    return false;
  }
  escreverU32(bytes + 4, identificador);
  return true;
}

// Imprime o payload enviado para comparacao com frm_payload na consola TTN.
void imprimirPayload(const uint8_t (&bytes)[COMPRIMENTO_PAYLOAD]) {
  Serial.print("payload_hex=");
  for (uint8_t valor : bytes) {
    Serial.printf("%02X", valor);
  }
  Serial.println();
}

// Inicializa o radio e faz uma tentativa de join sem apagar a NVS.
void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("Ensaio FPort 3: TODOS OS DADOS SAO FICTICIOS");
  Serial.println("Confirmar antena e end device de teste antes de transmitir");

  SPI.begin(PINO_SCK, PINO_MISO, PINO_MOSI, PINO_CS);
  ConfigLoRa_t configuracaoRadio;
  configuracaoRadio.frequency = RADIOLIB_UNIT_MEGA(868);
  int16_t resultado = radio.begin(configuracaoRadio);
  if (resultado != RADIOLIB_ERR_NONE) {
    Serial.printf("Falha ao iniciar SX1276: %d\n", resultado);
    return;
  }

  resultado = noLoRaWAN.beginOTAA(TTN_JOIN_EUI, TTN_DEV_EUI, nullptr, TTN_APP_KEY);
  if (resultado != RADIOLIB_ERR_NONE || !configurarPersistencia()) {
    Serial.printf("Falha OTAA/NVS: %d; envio parado\n", resultado);
    return;
  }

  Serial.println("A tentar join OTAA...");
  resultado = noLoRaWAN.activateOTAA();
  if (!gravacaoPersistenciaOk) {
    Serial.println("Falha ao guardar estado LoRaWAN; envio parado");
    return;
  }
  if (resultado != RADIOLIB_LORAWAN_NEW_SESSION &&
      resultado != RADIOLIB_LORAWAN_SESSION_RESTORED) {
    Serial.printf("Join falhou: %d; sem novas tentativas neste arranque\n", resultado);
    return;
  }
  adesaoConcluida = true;
  Serial.println("Join aceite localmente; verificar na TTN");
}

// Envia no maximo quatro uplinks, separados por um minuto, e depois para.
void loop() {
  if (!adesaoConcluida || proximoCenario >= TOTAL_CENARIOS) {
    delay(1000);
    return;
  }
  if (proximoCenario > 0 && millis() - ultimoEnvioMs < INTERVALO_ENVIOS_MS) {
    delay(1000);
    return;
  }

  uint8_t bytes[COMPRIMENTO_PAYLOAD];
  if (!prepararPayload(proximoCenario, bytes)) {
    Serial.println("Falha ao reservar ID/preparar payload; envio parado");
    adesaoConcluida = false;
    return;
  }

  Serial.printf("Tentativa %u/%u, tipo=%u, event_id=%lu, FPort=%u, bytes=%u\n",
                (unsigned)(proximoCenario + 1), (unsigned)TOTAL_CENARIOS,
                (unsigned)bytes[1], (unsigned long)((uint32_t)bytes[4] << 24 |
                (uint32_t)bytes[5] << 16 | (uint32_t)bytes[6] << 8 | bytes[7]),
                (unsigned)PORTA_APLICACAO, (unsigned)sizeof(bytes));
  imprimirPayload(bytes);

  ++proximoCenario;  // Conta tentativas, mesmo que o radio reporte falha.
  int16_t resultado = noLoRaWAN.sendReceive(bytes, sizeof(bytes), PORTA_APLICACAO, false);
  ultimoEnvioMs = millis();
  if (!gravacaoPersistenciaOk) {
    Serial.println("Falha ao guardar sessao/contadores; novos envios bloqueados");
    adesaoConcluida = false;
    return;
  }
  if (resultado < RADIOLIB_ERR_NONE) {
    Serial.printf("Falha local no uplink: %d\n", resultado);
  } else {
    Serial.printf("RadioLib aceitou o uplink: %d; confirmar rececao na TTN\n", resultado);
  }
  if (proximoCenario >= TOTAL_CENARIOS) {
    Serial.println("Ensaio concluido: quatro tentativas; nenhum envio automatico adicional");
  }
}
