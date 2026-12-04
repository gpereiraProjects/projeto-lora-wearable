#include "../headers/lorawan.h"

#include "../headers/config.h"
#include "../headers/ecg.h"
#include "../headers/events.h"
#include "../headers/gps.h"
#include "../headers/payload.h"

#include <Preferences.h>
#include <RadioLib.h>
#include <SPI.h>
#include <esp_idf_version.h>
#include <esp_task_wdt.h>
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
volatile bool emergenciaSolicitada = false;
volatile bool uplinkConfirmadoPelaRede = false;
volatile int16_t codigoErro = 0;
volatile uint32_t envios = 0;
bool gravacaoPersistenciaOk = true;
bool diagnosticoUplinkAtivo = false;

/**
 * @brief Dá margem ao watchdog para uma operação síncrona de receção LoRaWAN.
 * @param nenhum.
 * @return true se o watchdog foi configurado ou já tinha a margem necessária.
 * @details A RadioLib espera pelas janelas RX1/RX2 dentro de sendReceive(). A sonda
 * confirmada pode também aguardar uma retransmissão; a espera é legítima, mas excede
 * o timeout padrão de 10 s e deixa o IDLE0 sem executar.
 * @note Mantém o watchdog ativo nos dois núcleos; apenas aumenta o prazo para 30 s.
 */
bool configurarWatchdogRadio() {
  esp_err_t resultado;
#if ESP_IDF_VERSION_MAJOR >= 5
  esp_task_wdt_config_t configuracaoWatchdog = {};
  configuracaoWatchdog.timeout_ms = configuracao::WATCHDOG_REDE_MS;
  configuracaoWatchdog.idle_core_mask = (1U << portNUM_PROCESSORS) - 1U;
  configuracaoWatchdog.trigger_panic = true;
  resultado = esp_task_wdt_reconfigure(&configuracaoWatchdog);
  if (resultado == ESP_ERR_INVALID_STATE) {
    resultado = esp_task_wdt_init(&configuracaoWatchdog);
  }
#else
  uint32_t timeoutSegundos =
      (configuracao::WATCHDOG_REDE_MS + 999U) / 1000U;
  resultado = esp_task_wdt_reconfigure(timeoutSegundos, true);
  if (resultado == ESP_ERR_INVALID_STATE) {
    resultado = esp_task_wdt_init(timeoutSegundos, true);
  }
#endif
  if (resultado != ESP_OK) {
    Serial.printf("Task WDT config failed: %d\n", (int)resultado);
    return false;
  }
  return true;
}

/**
 * @brief Persiste o buffer de estado OTAA fornecido pela RadioLib.
 * @param dados Endereço dos bytes de persistência atualizados pela biblioteca.
 * @param tamanho Número de bytes que devem ser gravados.
 * @return nenhum; em caso de falha marca gravacaoPersistenciaOk como false.
 * @details Abre o namespace NVS "lorawan" em escrita, guarda os bytes na chave
 * "persist_v8", compara o número gravado com tamanho e fecha o namespace.
 * @note Callback registada em configurarPersistencia(); o chamador é a RadioLib.
 */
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

/**
 * @brief Restaura da NVS o buffer OTAA solicitado pela RadioLib.
 * @param dados Buffer de destino fornecido pela biblioteca.
 * @param tamanho Dimensão exata esperada pela versão atual da RadioLib.
 * @return nenhum; se a chave não puder ser lida integralmente, preenche o destino com 0.
 * @details Abre "lorawan" em leitura, copia "persist_v8" e fecha o namespace; o
 * comprimento é validado pelo chamador em configurarPersistencia().
 * @note Callback de restauro da persistência, chamada por loadBuffers()/RadioLib.
 */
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

/**
 * @brief Persiste o estado de sessão LoRaWAN atualizado pela RadioLib.
 * @param dados Buffer de sessão a gravar.
 * @param tamanho Número de bytes esperado para o buffer.
 * @return nenhum; assinala falha global se a abertura ou gravação não for completa.
 * @details Guarda os bytes em "session_v8" dentro do namespace NVS "lorawan" e fecha
 * a Preferences depois da operação.
 * @note Callback instalada em configurarPersistencia(); a sessão inclui estado como
 * contadores necessários à continuidade dos uplinks.
 */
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

/**
 * @brief Valida o estado NVS e configura a persistência da RadioLib 8.
 * @param nenhum.
 * @return true se o estado existente é coerente e loadBuffers() terminou sem erro;
 * false se NVS, legado, tamanhos ou restauro não forem aceites.
 * @details Carrega apenas persist_v8 para continuar a sequência de DevNonce num novo join.
 * Bloqueia o join se houver indícios de uso anterior sem o buffer atual de nonces.
 * @note Chamada pela tarefa() após beginOTAA(), antes da primeira tentativa de adesão.
 */
bool configurarPersistencia() {
  Preferences preferencias;
  if (!preferencias.begin("lorawan", false)) {
    return false;
  }
  bool legado = preferencias.isKey("nonces");
  bool temPersistencia = preferencias.isKey("persist_v8");
  bool temSessao = preferencias.isKey("session_v8");
  size_t tamanhoPersistencia = temPersistencia ? preferencias.getBytesLength("persist_v8") : 0;
  preferencias.end();

  if (legado && !temPersistencia) {
    Serial.println("NVS: nonces antigos; migracao pendente; join bloqueado");
    return false;
  }
  if ((temPersistencia && tamanhoPersistencia != RADIOLIB_LORAWAN_PERSISTENCE_BUF_SIZE) ||
      (temSessao && !temPersistencia)) {
    Serial.println("NVS: persistencia OTAA incompleta; join bloqueado");
    return false;
  }

  noLoRaWAN.setCallbackStorePersistence(guardarPersistencia);
  noLoRaWAN.setCallbackStoreSession(guardarSessao);
  if (temPersistencia) {
    noLoRaWAN.setCallbackRestorePersistence(restaurarPersistencia);
  }

  int16_t resultado = noLoRaWAN.loadBuffers();
  if (resultado != RADIOLIB_ERR_NONE) {
    Serial.printf("NVS: restauracao LoRaWAN falhou: %d; join bloqueado\n", resultado);
    return false;
  }
  return true;
}

/**
 * @brief Obtém, sem bloquear, o próximo evento na ordem de prioridade.
 * @param evento Referência preenchida com o evento removido da fila.
 * @return true se uma fila continha um evento; false se todas estavam vazias.
 * @details Consulta primeiro emergência, depois cancelamento e finalmente heartbeat;
 * operações não bloqueantes permitem à tarefa LoRaWAN continuar o ciclo de adesão.
 * @note Utilizada exclusivamente pela tarefa() de rádio.
 */
bool retirarProximo(Evento& evento) {
  return xQueueReceive(filaEmergencia, &evento, 0) == pdTRUE ||
         xQueueReceive(filaCancelamento, &evento, 0) == pdTRUE ||
         xQueueReceive(filaSinalPeriodico, &evento, 0) == pdTRUE;
}

void registarTentativaUplink(const Evento& evento, const uint8_t bytes[cargaUtil::COMPRIMENTO]) {
  constexpr char digitos[] = "0123456789ABCDEF";
  char hex[2 * cargaUtil::COMPRIMENTO + 1] = {};
  for (size_t i = 0; i < cargaUtil::COMPRIMENTO; ++i) {
    hex[2 * i] = digitos[bytes[i] >> 4];
    hex[2 * i + 1] = digitos[bytes[i] & 0x0F];
  }

  Serial.printf("Uplink tentativa fport=%u sonda=%u tipo=%u causa=%u id=%lu "
                "bpm=%u bpm_ref=%u lat_e6=%ld lon_e6=%ld payload_hex=%s\n",
                (unsigned)configuracao::PORTA_APLICACAO, (unsigned)evento.verificarComunicacao,
                (unsigned)evento.tipo, (unsigned)evento.causa, (unsigned long)evento.identificador,
                evento.bpmValido ? (unsigned)evento.bpm : 0U,
                evento.bpmValido ? (unsigned)evento.bpmReferencia : 0U,
                evento.gps.posicaoValida ? (long)evento.gps.latitudeE6 : 0L,
                evento.gps.posicaoValida ? (long)evento.gps.longitudeE6 : 0L, hex);
}

/**
 * @brief Executa o ciclo de vida LoRaWAN e processa as filas de eventos.
 * @param contexto Parâmetro da tarefa FreeRTOS; não é usado.
 * @return Não retorna enquanto a tarefa estiver ativa; termina-se em falha fatal de rádio/NVS.
 * @details Inicializa SPI/SX1276 em EU868, configura OTAA e valida/restaura NVS antes do
 * join. Tenta aderir com espera crescente; após sessão ativa, escolhe eventos pela
 * prioridade, permite ultrapassagem por emergência, refresca GPS/BPM em heartbeats,
 * codifica 24 bytes e envia no FPort configurado. Em erro mantém o evento para retry;
 * em sucesso atualiza contadores e limpa a média BPM quando aplicável. Verifica a flag
 * de falha de persistência após chamadas RadioLib e encerra a tarefa se detetada.
 * @note Criada por lorawan::iniciar() no núcleo 0; aceitação local do rádio não equivale
 * a confirmação de receção pela TTN.
 */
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
  bool classeCAtiva = false;
  constexpr uint8_t MAX_TENTATIVAS_SONDA_EM_EMERGENCIA = 3;
  uint8_t tentativasSonda = 0;
  uint8_t payloadDownlink[RADIOLIB_LORAWAN_MAX_PAYLOAD_SIZE + 1];
  auto processarDownlink = [&](int16_t rececao, const LoRaWANEvent_t& eventoDownlink,
                              size_t tamanhoDownlink) {
    static const char resetNormal[] = "RESET_NORMAL";
    if (rececao <= 0 || eventoDownlink.fPort != configuracao::PORTA_COMANDOS ||
        tamanhoDownlink != sizeof(resetNormal) - 1 ||
        memcmp(payloadDownlink, resetNormal, sizeof(resetNormal) - 1) != 0) {
      return false;
    }

    Serial.println("Received RESET_NORMAL downlink");
    if (!eventos::comandoResetNormalRecebido()) return false;

    emergenciaSolicitada = false;
    if (classeCAtiva) {
      int16_t resultadoClasse = noLoRaWAN.setClass(RADIOLIB_LORAWAN_CLASS_A);
      if (resultadoClasse == RADIOLIB_ERR_NONE) {
        classeCAtiva = false;
        Serial.println("RESET_NORMAL: Class A restored");
      } else {
        codigoErro = resultadoClasse;
        Serial.printf("Class A restore failed: %d\n", resultadoClasse);
      }
    }
    return true;
  };

  for (;;) {
    uint32_t agora = millis();

    if (!sessaoAtiva) {
      if (!adesaoTentada || (int32_t)(agora - proximaAdesao) >= 0) {
        adesaoTentada = true;
        LoRaWANJoinEvent_t adesao{};
        int16_t resultado = noLoRaWAN.activateOTAA(&adesao);

        if (!gravacaoPersistenciaOk) {
          codigoErro = -32000;
          Serial.println("LoRaWAN NVS write failed; join stopped");
          vTaskDelete(nullptr);
        }

        if (resultado == RADIOLIB_LORAWAN_NEW_SESSION) {
          sessaoAtiva = true;
          codigoErro = 0;
          Serial.printf("OTAA joined: nova sessao DevAddr=%08lX DevNonce=%u\n",
                        (unsigned long)noLoRaWAN.getDevAddr(), (unsigned)adesao.devNonce);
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
      bool querClasseC = emergenciaSolicitada;
      if (querClasseC != classeCAtiva) {
        int16_t resultadoClasse = noLoRaWAN.setClass(
            querClasseC ? RADIOLIB_LORAWAN_CLASS_C : RADIOLIB_LORAWAN_CLASS_A);
        if (resultadoClasse == RADIOLIB_ERR_NONE) {
          classeCAtiva = querClasseC;
          Serial.println(classeCAtiva ? "Emergency: Class C active" : "Normal: Class A active");
        } else {
          Serial.printf("LoRaWAN class switch failed: %d\n", resultadoClasse);
        }
      }

      if (classeCAtiva) {
        size_t tamanhoDownlink = sizeof(payloadDownlink);
        LoRaWANEvent_t eventoDownlink = {};
        int16_t rececao = noLoRaWAN.getDownlinkClassC(
            payloadDownlink, &tamanhoDownlink, &eventoDownlink);
        if (processarDownlink(rececao, eventoDownlink, tamanhoDownlink) &&
            temPendente && pendente.verificarComunicacao) {
          temPendente = false;
          ultimaTentativa = 0;
        }
      }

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
        if (diagnosticoUplinkAtivo) {
          registarTentativaUplink(pendente, bytes);
        }
        size_t tamanhoDownlink = 0;
        LoRaWANEvent_t detalhesDownlink = {};
        if (pendente.verificarComunicacao) {
          ++tentativasSonda;
          Serial.println("Starting confirmed LoRaWAN connectivity probe");
        }
        int16_t resultado =
            noLoRaWAN.sendReceive(bytes, sizeof(bytes), configuracao::PORTA_APLICACAO,
                                  payloadDownlink, &tamanhoDownlink,
                                  pendente.verificarComunicacao, nullptr,
                                  &detalhesDownlink);

        if (!gravacaoPersistenciaOk) {
          codigoErro = -32000;
          Serial.println("LoRaWAN NVS write failed; uplinks stopped");
          vTaskDelete(nullptr);
        }

        processarDownlink(resultado, detalhesDownlink, tamanhoDownlink);
        if (pendente.verificarComunicacao) {
          bool confirmado = resultado > RADIOLIB_ERR_NONE && detalhesDownlink.confirming;
          if (confirmado) {
            uplinkConfirmadoPelaRede = true;
            codigoErro = 0;
            Serial.println("Connectivity probe acknowledged by network");
          } else {
            codigoErro = resultado;
            Serial.printf("Connectivity probe not confirmed: result=%d downlink_ack=%d\n",
                          resultado, detalhesDownlink.confirming ? 1 : 0);
          }
          if (resultado >= RADIOLIB_ERR_NONE) {
            ++envios;
            if (pendente.tipo != TipoEvento::Cancelamento) {
              ecg::limparMediaBpm();
            }
          }
          temPendente = !confirmado && emergenciaSolicitada &&
                        tentativasSonda < MAX_TENTATIVAS_SONDA_EM_EMERGENCIA;
          ultimaTentativa = temPendente ? millis() : 0;
        } else if (resultado >= RADIOLIB_ERR_NONE) {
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

    vTaskDelay(pdMS_TO_TICKS(emergenciaSolicitada ? 20 : 50));
  }
}

}  // namespace

namespace lorawan {

/**
 * @brief Cria as filas de eventos e inicia a tarefa LoRaWAN.
 * @param diagnosticoUplink Ativa o registo do payload antes de o enviar.
 * @return true se todas as filas e a tarefa foram criadas; false em qualquer falha.
 * @details Cria fila de emergência (capacidade 8), cancelamento (8) e heartbeat (1,
 * overwrite), depois lança tarefa() com stack, prioridade e núcleo configurados.
 * @note Chamada por eventos::iniciar() no arranque.
 */
bool iniciar(bool diagnosticoUplink) {
  diagnosticoUplinkAtivo = diagnosticoUplink;
  if (!configurarWatchdogRadio()) {
    Serial.println("Task WDT kept existing timeout; LoRaWAN RX windows may exceed it");
  }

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

/**
 * @brief Encaminha um evento para a fila de acordo com tipo e prioridade.
 * @param evento Evento a copiar para a fila de transmissão.
 * @return true se a fila aceitou a operação; false se as filas não existem ou estão cheias.
 * @details Heartbeat usa xQueueOverwrite(), preservando só o sinal periódico mais recente.
 * Cancelamento vai à sua fila própria; SOS e alarme automático usam a fila de emergência.
 * Os eventos não periódicos são enviados sem espera para não bloquear o gestor.
 * @note Chamada por eventos::atualizar() e pelos caminhos de retry locais.
 */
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

void definirEmergencia(bool ativa) { emergenciaSolicitada = ativa; }

/**
 * @brief Consulta se a tarefa LoRaWAN estabeleceu uma sessão neste arranque.
 * @param nenhum.
 * @return true após NEW_SESSION; false até então.
 * @details Lê a flag partilhada sessaoAtiva, atualizada pela tarefa de rádio.
 * @note Consultada pelo OLED e pelo diagnóstico serial; não prova uplink recebido na TTN.
 */
bool ligadoARede() {
  return sessaoAtiva;
}

/**
 * @brief Consulta se o teste confirmado recebeu ACK neste arranque.
 * @param nenhum.
 * @return true apenas após um uplink confirmado ser reconhecido num downlink.
 * @details O ACK confirma a sonda enviada após o join OTAA.
 * @note Consultada pelo gestor de inicialização.
 */
bool comunicacaoConfirmada() {
  return uplinkConfirmadoPelaRede;
}

/**
 * @brief Consulta o último código de erro da camada LoRaWAN.
 * @param nenhum.
 * @return Código RadioLib mais recente, zero quando não há erro registado.
 * @details Lê codigoErro, que é atualizado em inicialização, join, persistência e envio.
 * @note Consultada pelo diagnóstico serial.
 */
int16_t ultimoErro() {
  return codigoErro;
}

/**
 * @brief Devolve o total de envios aceites localmente pelo rádio.
 * @param nenhum.
 * @return Contador de uplinks incrementado quando sendReceive() não devolve erro.
 * @details Retorna envios sem o alterar; não representa confirmação da aplicação TTN.
 * @note Função de consulta pública para diagnóstico/telemetria local.
 */
uint32_t totalEnviados() {
  return envios;
}

}  // namespace lorawan
