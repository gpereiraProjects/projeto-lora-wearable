#include "../headers/lorawan.h"

#include "../headers/config.h"
#include "../headers/ecg.h"
#include "../headers/gps.h"
#include "../headers/payload.h"

#include <Preferences.h>
#include <RadioLib.h>
#include <SPI.h>
#include <freertos/queue.h>
#include <freertos/task.h>

#include <cstring>

#include "../headers/credentials.h"

namespace {

SX1276 radio = new Module(configuracao::PINO_LORA_CS,
                          configuracao::PINO_LORA_DIO0,
                          configuracao::PINO_LORA_RESET,
                          configuracao::PINO_LORA_DIO1);
const LoRaWANBand_t regiao = EU868;
LoRaWANNode noLoRaWAN(&radio, &regiao, 0);

QueueHandle_t filaEmergencia = nullptr;
QueueHandle_t filaCancelamento = nullptr;
QueueHandle_t filaSinalPeriodico = nullptr;
volatile bool sessaoAtiva = false;
volatile int16_t codigoErro = 0;
volatile uint32_t envios = 0;
bool gravacaoPersistenciaOk = true;

// Grava o buffer de persistência OTAA quando a RadioLib o atualiza.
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

// Restaura o buffer OTAA validado antes de permitir uma nova ativação.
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

// Guarda o estado da sessão após cada uplink para preservar o contador.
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

// Restaura a sessão guardada, incluindo o contador dos uplinks.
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

// Rejeita nonces legados e configura os callbacks de NVS da RadioLib 8.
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
    Serial.println("NVS: nonces antigos; migracao pendente; join bloqueado");
    return false;
  }
  if ((temPersistencia && tamanhoPersistencia != RADIOLIB_LORAWAN_PERSISTENCE_BUF_SIZE) ||
      (temSessao && (!temPersistencia || tamanhoSessao != RADIOLIB_LORAWAN_SESSION_BUF_SIZE))) {
    Serial.println("NVS: buffers LoRaWAN incompletos; join bloqueado");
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
    Serial.printf("NVS: restauracao LoRaWAN falhou: %d; join bloqueado\n", resultado);
    return false;
  }
  return true;
}

// Retira o próximo evento segundo a prioridade das três filas.
bool retirarProximo(Evento& evento) {
  return xQueueReceive(filaEmergencia, &evento, 0) == pdTRUE ||
         xQueueReceive(filaCancelamento, &evento, 0) == pdTRUE ||
         xQueueReceive(filaSinalPeriodico, &evento, 0) == pdTRUE;
}

// Gere rádio, OTAA, prioridades, uplinks e tentativas locais de reenvio.
void tarefa(void*) {
  SPI.begin(configuracao::PINO_LORA_SCK, configuracao::PINO_LORA_MISO,
            configuracao::PINO_LORA_MOSI, configuracao::PINO_LORA_CS);
  ConfigLoRa_t configuracaoRadio;
  configuracaoRadio.frequency = RADIOLIB_UNIT_MEGA(868);
  codigoErro = radio.begin(configuracaoRadio);
  if (codigoErro != RADIOLIB_ERR_NONE) {
    Serial.printf("Radio init: %d\n", codigoErro);
    vTaskDelete(nullptr);
  }

  codigoErro = noLoRaWAN.beginOTAA(TTN_JOIN_EUI, TTN_DEV_EUI, nullptr, TTN_APP_KEY);
  if (codigoErro != RADIOLIB_ERR_NONE || !configurarPersistencia()) {
    Serial.println("OTAA/NVS init failed; join stopped to protect DevNonce");
    vTaskDelete(nullptr);
  }

  uint32_t proximaAdesao = 0;
  uint32_t ultimaTentativa = 0;
  uint8_t falhasAdesao = 0;
  bool adesaoTentada = false;
  Evento pendente;
  Evento adiado;
  bool temPendente = false;
  bool temAdiado = false;

  for (;;) {
    uint32_t agora = millis();

    if (!sessaoAtiva) {
      if (!adesaoTentada || (int32_t)(agora - proximaAdesao) >= 0) {
        adesaoTentada = true;
        int16_t resultado = noLoRaWAN.activateOTAA();

        if (!gravacaoPersistenciaOk) {
          codigoErro = -32000;
          Serial.println("LoRaWAN NVS write failed; join stopped");
          vTaskDelete(nullptr);
        }

        if (resultado == RADIOLIB_LORAWAN_NEW_SESSION ||
            resultado == RADIOLIB_LORAWAN_SESSION_RESTORED) {
          sessaoAtiva = true;
          codigoErro = 0;
          Serial.println("OTAA joined");
        } else {
          codigoErro = resultado;
          Serial.printf("OTAA failed: %d\n", resultado);
          uint32_t espera =
              configuracao::REPETIR_ADESAO_MS << min(falhasAdesao, (uint8_t)5);
          proximaAdesao = millis() + min(espera, configuracao::REPETIR_ADESAO_MAX_MS);
          if (falhasAdesao < 5) {
            ++falhasAdesao;
          }
        }
      }
    } else {
      if (!temPendente && temAdiado) {
        pendente = adiado;
        temPendente = true;
        temAdiado = false;
      }
      if (!temPendente) {
        temPendente = retirarProximo(pendente);
      }

      // Uma emergência nova ultrapassa um cancelamento ou heartbeat em espera.
      if (temPendente && !temAdiado &&
          pendente.tipo != TipoEvento::AlarmeAutomatico &&
          pendente.tipo != TipoEvento::SosManual) {
        Evento urgente;
        if (xQueueReceive(filaEmergencia, &urgente, 0) == pdTRUE ||
            (pendente.tipo == TipoEvento::SinalPeriodico &&
             xQueueReceive(filaCancelamento, &urgente, 0) == pdTRUE)) {
          adiado = pendente;
          temAdiado = true;
          pendente = urgente;
          ultimaTentativa = 0;
        }
      }

      if (temPendente &&
          (!ultimaTentativa || agora - ultimaTentativa >= configuracao::REPETIR_ENVIO_MS)) {
        if (pendente.tipo == TipoEvento::SinalPeriodico) {
          pendente.ocorreuMs = millis();
          pendente.gps = sensorGps::obterLeitura();
          pendente.instanteUtc = pendente.gps.horaValida ? pendente.gps.instanteUtc : 0;
        }

        if (pendente.tipo != TipoEvento::Cancelamento) {
          LeituraEcg coracao = ecg::obterLeitura();
          pendente.bpm = ecg::mediaBpm();
          pendente.bpmValido = pendente.bpm != 0 && coracao.sinalValido;
          pendente.bpmReferencia = coracao.bpmReferencia;
        }

        uint8_t bytes[cargaUtil::COMPRIMENTO];
        cargaUtil::codificar(pendente, bytes);
        int16_t resultado =
            noLoRaWAN.sendReceive(bytes, sizeof(bytes), configuracao::PORTA_APLICACAO, false);

        if (!gravacaoPersistenciaOk) {
          codigoErro = -32000;
          Serial.println("LoRaWAN NVS write failed; uplinks stopped");
          vTaskDelete(nullptr);
        }

        if (resultado >= RADIOLIB_ERR_NONE) {
          if (pendente.tipo != TipoEvento::Cancelamento) {
            ecg::limparMediaBpm();
          }
          ++envios;
          temPendente = false;
          ultimaTentativa = 0;
          codigoErro = 0;
          Serial.printf("Uplink type=%u id=%lu\n",
                        (unsigned)pendente.tipo, (unsigned long)pendente.identificador);
        } else {
          codigoErro = resultado;
          ultimaTentativa = millis();
          Serial.printf("Uplink failed: %d\n", resultado);
        }
      }
    }

    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

}  // namespace

namespace lorawan {

// Cria as filas de prioridade e inicia a tarefa de rede no núcleo 0.
bool iniciar() {
  filaEmergencia = xQueueCreate(8, sizeof(Evento));
  filaCancelamento = xQueueCreate(8, sizeof(Evento));
  filaSinalPeriodico = xQueueCreate(1, sizeof(Evento));
  if (!filaEmergencia || !filaCancelamento || !filaSinalPeriodico) {
    return false;
  }

  return xTaskCreatePinnedToCore(tarefa, "LoRaWAN", configuracao::PILHA_REDE_BYTES,
                                 nullptr, configuracao::PRIORIDADE_REDE, nullptr,
                                 0) == pdPASS;
}

// Adiciona um evento à fila adequada, substituindo heartbeat antigo.
bool enfileirar(const Evento& evento) {
  if (!filaEmergencia || !filaCancelamento || !filaSinalPeriodico) {
    return false;
  }
  if (evento.tipo == TipoEvento::SinalPeriodico) {
    return xQueueOverwrite(filaSinalPeriodico, &evento) == pdPASS;
  }

  QueueHandle_t fila =
      evento.tipo == TipoEvento::Cancelamento ? filaCancelamento : filaEmergencia;
  return xQueueSend(fila, &evento, 0) == pdPASS;
}

// Indica se o dispositivo já tem uma sessão OTAA ativa.
bool ligadoARede() {
  return sessaoAtiva;
}

// Devolve o último erro observado pela tarefa LoRaWAN.
int16_t ultimoErro() {
  return codigoErro;
}

// Conta uplinks aceites localmente por RadioLib.
uint32_t totalEnviados() {
  return envios;
}

}  // namespace lorawan
