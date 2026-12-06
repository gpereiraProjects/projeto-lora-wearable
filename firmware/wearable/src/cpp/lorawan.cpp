#include "../headers/lorawan.h"

#include "../headers/config.h"
#include "../headers/ecg.h"
#include "../headers/events.h"
#include "../headers/gps.h"
#include "../headers/payload.h"
#include "../headers/delivery.h"
#include <atomic>
#include <esp_timer.h>
#include <esp_system.h>
#include <esp_random.h>
#include "../headers/network_policy.h"

#include <Preferences.h>
#include "../headers/log.h"
#include <RadioLib.h>
#include <SPI.h>
#include <esp_idf_version.h>
#include <esp_task_wdt.h>
#include <freertos/queue.h>
#include <freertos/task.h>

#include <cstring>

#include "../headers/credentials.h"

static_assert(portTICK_PERIOD_MS == 1, "A espera RadioLib requer tick FreeRTOS de 1 ms");

namespace {

TaskHandle_t referenciaTarefa = nullptr;
politicaRede::Orcamento orcamento;
bool falhaOrcamento = false;
uint32_t confirmadosJanela = 0;
int64_t fimQuotaUs = 0;
uint32_t esperarAcks() {
  if (configuracao::DEMONSTRACAO) return 0;
  const int64_t agora = esp_timer_get_time();
  if (agora >= fimQuotaUs) { confirmadosJanela = 0; fimQuotaUs = agora + INT64_C(86400000000); }
  return confirmadosJanela < 10 ? 0 : (uint32_t)((fimQuotaUs - agora + 999) / 1000);
}
uint32_t (*estimarToa)(size_t) = nullptr;

// RadioLib 8 pode repetir NbTrans dentro de sendReceive(). O gate fisico evita
// que essas repeticoes escapem ao timeUntilUplink() verificado pela aplicacao.
class RadioRegulado : public SX1276 {
  bool tx = false;
  uint32_t intervalo = 0;
public:
  using SX1276::SX1276;
  int16_t stageMode(RadioModeType_t modo, RadioModeConfig_t* cfg) override {
    tx = modo == RADIOLIB_RADIO_MODE_TX;
    if (tx) {
      if (orcamento.restante(esp_timer_get_time())) return RADIOLIB_ERR_UPLINK_UNAVAILABLE;
      const bool confirmado = cfg->transmit.data && (cfg->transmit.data[0] & 0xE0) == 0x80;
      if (confirmado && esperarAcks()) return RADIOLIB_ERR_UPLINK_UNAVAILABLE;
      intervalo = politicaRede::intervaloAirtime(estimarToa(cfg->transmit.len));
      Preferences nvs;
      // Reservar ANTES de TX: reboot reimpoe todo o intervalo, conservadoramente.
      if (!nvs.begin("lorawan", false)) { falhaOrcamento = true; return -32000; }
      bool ok = nvs.putUInt("airtime_wait", intervalo) == sizeof(intervalo);
      if (confirmado && !configuracao::DEMONSTRACAO) {
        ++confirmadosJanela;
        ok &= nvs.putUInt("ack_count", confirmadosJanela) == sizeof(confirmadosJanela);
      }
      nvs.end();
      if (!ok) { falhaOrcamento = true; return -32000; }
    }
    return SX1276::stageMode(modo, cfg);
  }
  int16_t launchMode() override {
    if (tx && orcamento.restante(esp_timer_get_time())) return RADIOLIB_ERR_UPLINK_UNAVAILABLE;
    const int16_t resultado = SX1276::launchMode();
    if (tx && resultado == RADIOLIB_ERR_NONE) orcamento.reservar(esp_timer_get_time(), intervalo);
    return resultado;
  }
};

Module moduloRadio(configuracao::PINO_LORA_CS,
                   configuracao::PINO_LORA_DIO0,
                   configuracao::PINO_LORA_RESET,
                   configuracao::PINO_LORA_DIO1);
RadioRegulado radio(&moduloRadio);
const LoRaWANBand_t regiao = EU868;
class RedeRegulada : public LoRaWANNode {
public:
  using LoRaWANNode::LoRaWANNode;
  uint32_t estimar(size_t tamanho) {
    const auto& d = band->dataRates[channels[RADIOLIB_LORAWAN_UPLINK].dr];
    return (phyLayer->calculateTimeOnAir(d.modem, d.dr, d.pc, tamanho) + 999) / 1000;
  }
};
RedeRegulada noLoRaWAN(&radio, &regiao, 0);

void esperarRadio(RadioLibTime_t ms) {
  // RadioLib poe o SX1276 em sleep nas esperas SEM IRQ. Em TX/RX devemos
  // regressar logo que DIO0/DIO1 suba, ou o timestamp TX/RX ficaria atrasado.
  // SleepCb_t nao recebe wfi na RadioLib 8.0.0: uma leitura distingue as duas
  // esperas. Usar a API publica de Module; SX127x::getMod() e protected.
  // Ler so uma vez, fora do ciclo, para nao acrescentar SPI a cada tick.
  const int16_t modo = moduloRadio.SPIgetRegValue(RADIOLIB_SX127X_REG_OP_MODE, 2, 0);
  // TX/RX pode ja ter terminado e voltado a standby antes desta leitura.
  // So sleep (usado pela RadioLib em !wfi) permite ignorar DIO pendente.
  const bool irq = modo > RADIOLIB_SX127X_SLEEP;
  const int64_t fim = esp_timer_get_time() + (int64_t)ms * 1000;
  for (;;) {
    if (irq && (digitalRead(configuracao::PINO_LORA_DIO0) || digitalRead(configuracao::PINO_LORA_DIO1))) return;
    const int64_t falta = fim - esp_timer_get_time();
    if (falta <= 0) return;
    if (falta > 2000) {
      const uint32_t espera = irq ? 1 : (uint32_t)(falta / 1000 - 2);
      vTaskDelay(std::max(TickType_t(1), pdMS_TO_TICKS(espera)));
    } else delayMicroseconds((uint32_t)std::min(falta, int64_t(500)));
  }
}

uint32_t esperarAirtime(bool confirmado = false) {
  return std::max(std::max((uint32_t)noLoRaWAN.timeUntilUplink(),
                          orcamento.restante(esp_timer_get_time())), confirmado ? esperarAcks() : 0U);
}

QueueHandle_t filaEmergencia = nullptr;
QueueHandle_t filaConfirmacao = nullptr;
QueueHandle_t filaCancelamento = nullptr;
QueueHandle_t filaSinalPeriodico = nullptr;
std::atomic<bool> sessaoAtiva{false};
std::atomic<bool> emergenciaSolicitada{false};
std::atomic<bool> uplinkConfirmadoPelaRede{false};
std::atomic<int16_t> codigoErro{0};
std::atomic<uint32_t> envios{0};
bool gravacaoPersistenciaOk = true;
bool diagnosticoUplinkAtivo = false;
std::atomic<uint32_t> recusasEmergencia{0};
std::atomic<uint32_t> recusasConfirmacao{0};
std::atomic<uint32_t> recusasCancelamento{0};
std::atomic<uint32_t> heartbeatsSubstituidos{0};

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
    logSeguro("Task WDT config failed: %d\n", (int)resultado);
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
    logSeguro("NVS: restauracao LoRaWAN falhou: %d; join bloqueado\n", resultado);
    return false;
  }
  return true;
}

// So a tarefa LoRaWAN possui estes pendentes. Nao ha um slot "adiado" global.
void preencherPendentes(std::array<entregas::PendenteRadio, entregas::TOTAL_CLASSES>& pendentes) {
  const QueueHandle_t filas[] = {filaEmergencia, filaConfirmacao, filaCancelamento, filaSinalPeriodico};
  for (size_t i = 0; i < pendentes.size(); ++i) {
    auto& p = pendentes[i];
    if (!p.ocupado && xQueueReceive(filas[i], &p.evento, 0) == pdTRUE) {
      p.ocupado = true;
      p.tentou = p.ackRecebido = false;
    }
  }
}

void registarTentativaUplink(const Evento& evento, const uint8_t bytes[cargaUtil::COMPRIMENTO]) {
  constexpr char digitos[] = "0123456789ABCDEF";
  char hex[2 * cargaUtil::COMPRIMENTO + 1] = {};
  for (size_t i = 0; i < cargaUtil::COMPRIMENTO; ++i) {
    hex[2 * i] = digitos[bytes[i] >> 4];
    hex[2 * i + 1] = digitos[bytes[i] & 0x0F];
  }

  logSeguro("Uplink tentativa fport=%u sonda=%u tipo=%u causa=%u id=%lu "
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
[[noreturn]] void pararRadio() {
  sessaoAtiva = false;
  uplinkConfirmadoPelaRede = false;
  // Manter o handle valido: produtores/diagnostico podem ainda referenciar esta tarefa.
  for (;;) ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
}

void tarefa(void*) {
  SPI.begin(configuracao::PINO_LORA_SCK, configuracao::PINO_LORA_MISO,
            configuracao::PINO_LORA_MOSI, configuracao::PINO_LORA_CS);
  ConfigLoRa_t configuracaoRadio;
  configuracaoRadio.frequency = RADIOLIB_UNIT_MEGA(868);
  codigoErro = radio.begin(configuracaoRadio);
  if (codigoErro != RADIOLIB_ERR_NONE) {
    logSeguro("Radio init: %d\n", codigoErro.load());
    pararRadio();
  }

  codigoErro = noLoRaWAN.beginOTAA(TTN_JOIN_EUI, TTN_DEV_EUI, nullptr, TTN_APP_KEY);
  if (codigoErro != RADIOLIB_ERR_NONE || !configurarPersistencia()) {
    if (codigoErro.load() == RADIOLIB_ERR_NONE) codigoErro = -32000;
    Serial.println("OTAA/NVS init failed; join stopped to protect DevNonce");
    pararRadio();
  }

  estimarToa = [](size_t tamanho) { return noLoRaWAN.estimar(tamanho); };
  noLoRaWAN.setSleepFunction(esperarRadio);
  noLoRaWAN.setDutyCycle(true, configuracao::AIRTIME_EU868_MS_HORA);
  Preferences tempoRadio;
  if (!tempoRadio.begin("lorawan", true)) { pararRadio(); return; }
  const uint32_t intervaloGuardado = tempoRadio.getUInt("airtime_wait", 0);
  confirmadosJanela = tempoRadio.getUInt("ack_count", 0);
  fimQuotaUs = esp_timer_get_time() + INT64_C(86400000000);
  tempoRadio.end();
  orcamento.reservar(esp_timer_get_time(), intervaloGuardado);
  uint32_t proximaAdesao = millis();
  uint8_t falhasAdesao = 0;
  bool adesaoTentada = false;
  std::array<entregas::PendenteRadio, entregas::TOTAL_CLASSES> pendentes{};
  bool classeCAtiva = false;
  bool classeTentada = false;
  bool classeDesejadaAnterior = false;
  uint32_t ultimaTentativaClasse = 0;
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

    const bool aceite = eventos::comandoResetNormalRecebido();
    Serial.println(aceite ? "RESET_NORMAL queued for owner" : "RESET_NORMAL has no matching local state");
    return aceite;
  };

  for (;;) {
    uint32_t agora = millis();

    if (sessaoAtiva.load() && !noLoRaWAN.isActivated()) {
      sessaoAtiva = false; uplinkConfirmadoPelaRede = false;
      classeCAtiva = false; adesaoTentada = false;
      proximaAdesao = agora;
    }
    if (!sessaoAtiva) {
      if ((!adesaoTentada || (int32_t)(agora - proximaAdesao) >= 0) && !esperarAirtime()) {
        adesaoTentada = true;
        LoRaWANJoinEvent_t adesao{};
        int16_t resultado = noLoRaWAN.activateOTAA(&adesao);

        if (!gravacaoPersistenciaOk || falhaOrcamento) {
          codigoErro = -32000;
          Serial.println("LoRaWAN NVS write failed; join stopped");
          pararRadio();
        }

        if (resultado == RADIOLIB_LORAWAN_NEW_SESSION) {
          sessaoAtiva = true;
          falhasAdesao = 0;
          codigoErro = 0;
          logSeguro("OTAA joined: nova sessao DevAddr=%08lX DevNonce=%u\n",
                        (unsigned long)noLoRaWAN.getDevAddr(), (unsigned)adesao.devNonce);
        } else {
          codigoErro = resultado;
          logSeguro("OTAA failed: %d\n", resultado);
          proximaAdesao = millis() + politicaRede::backoffJoin(falhasAdesao, esp_random());
          if (falhasAdesao < 5) {
            ++falhasAdesao;
          }
        }
      }
    } else {
      bool querClasseC = emergenciaSolicitada;
      if (querClasseC != classeDesejadaAnterior) { classeTentada = false; classeDesejadaAnterior = querClasseC; }
      if (querClasseC != classeCAtiva && (!classeTentada || agora - ultimaTentativaClasse >= 60000)) {
        classeTentada = true;
        ultimaTentativaClasse = agora;
        int16_t resultadoClasse = noLoRaWAN.setClass(
            querClasseC ? RADIOLIB_LORAWAN_CLASS_C : RADIOLIB_LORAWAN_CLASS_A);
        if (resultadoClasse == RADIOLIB_ERR_NONE) {
          classeCAtiva = querClasseC;
          Serial.println(classeCAtiva ? "Emergency: Class C active" : "Normal: Class A active");
        } else {
          logSeguro("LoRaWAN class switch failed: %d\n", resultadoClasse);
        }
      }

      if (classeCAtiva) {
        size_t tamanhoDownlink = sizeof(payloadDownlink);
        LoRaWANEvent_t eventoDownlink = {};
        int16_t rececao = noLoRaWAN.getDownlinkClassC(
            payloadDownlink, &tamanhoDownlink, &eventoDownlink);
        processarDownlink(rececao, eventoDownlink, tamanhoDownlink);
      }

      // Um ACK e comunicado ao proprietario antes de libertar o slot. Se a mailbox
      // estiver cheia, conservar o resultado e tentar publicar no polling seguinte.
      for (auto& p : pendentes) {
        if (p.ocupado && p.ackRecebido &&
            eventos::notificarEntregaConfirmada(p.evento.tipo, p.evento.identificador)) p = {};
      }
      preencherPendentes(pendentes);
      std::array<uint32_t, entregas::TOTAL_CLASSES> indisponivel{};
      for (size_t i = 0; i < pendentes.size(); ++i)
        if (pendentes[i].ocupado)
          indisponivel[i] = esperarAirtime(entregas::duravel(pendentes[i].evento.tipo) ||
                                         pendentes[i].evento.verificarComunicacao);
      const int indice = entregas::selecionar(pendentes, millis(), configuracao::REPETIR_ENVIO_MS, indisponivel);
      if (indice >= 0 && !esperarAirtime(entregas::duravel(pendentes[indice].evento.tipo) ||
                                       pendentes[indice].evento.verificarComunicacao)) {
        auto& envio = pendentes[indice];
        Evento& pendente = envio.evento;
        if (pendente.tipo == TipoEvento::SinalPeriodico) {
          pendente.gps = sensorGps::obterLeitura();
          pendente.ocorreuMs = millis();
          pendente.instanteUtc = pendente.gps.horaValida ? pendente.gps.instanteUtc : 0;
        }
        if (pendente.tipo != TipoEvento::Cancelamento) {
          const LeituraEcg coracao = ecg::obterLeitura();
          pendente.bpm = ecg::mediaBpm();
          pendente.bpmReferencia = coracao.bpmReferencia;
          pendente.bpmValido = coracao.sinalValido && coracao.bpmValido &&
              pendente.bpm >= 1 && pendente.bpm <= 250 &&
              pendente.bpmReferencia >= 1 && pendente.bpmReferencia <= 250;
          if (!pendente.bpmValido) pendente.bpm = pendente.bpmReferencia = 0;
        }

        uint8_t bytes[cargaUtil::COMPRIMENTO];
        cargaUtil::codificar(pendente, bytes);
        if (diagnosticoUplinkAtivo) registarTentativaUplink(pendente, bytes);
        const bool critico = entregas::duravel(pendente.tipo);
        const bool pedirAck = critico || pendente.verificarComunicacao;
        size_t tamanhoDownlink = 0;
        LoRaWANEvent_t detalhesDownlink = {};
        if (pendente.verificarComunicacao) {
          ++tentativasSonda;
          Serial.println("Starting confirmed LoRaWAN connectivity probe");
        }
        const int16_t resultado = noLoRaWAN.sendReceive(
            bytes, sizeof(bytes), configuracao::PORTA_APLICACAO, payloadDownlink,
            &tamanhoDownlink, pedirAck, nullptr, &detalhesDownlink);
        if (!gravacaoPersistenciaOk || falhaOrcamento) {
          codigoErro = -32000;
          Serial.println("LoRaWAN NVS write failed; uplinks stopped");
          pararRadio();
        }
        processarDownlink(resultado, detalhesDownlink, tamanhoDownlink);
        if (resultado == RADIOLIB_ERR_NETWORK_NOT_JOINED || !noLoRaWAN.isActivated()) {
          sessaoAtiva = false; uplinkConfirmadoPelaRede = false;
          classeCAtiva = false; adesaoTentada = false; proximaAdesao = millis();
        }
        const bool confirmado = resultado > RADIOLIB_ERR_NONE && detalhesDownlink.confirming;
        if (resultado >= RADIOLIB_ERR_NONE) {
          ++envios;
          if (pendente.tipo != TipoEvento::Cancelamento) ecg::limparMediaBpm();
        }
        if (confirmado && pendente.verificarComunicacao) uplinkConfirmadoPelaRede = true;
        if (critico && confirmado) {
          codigoErro = 0;
          logSeguro("Uplink acknowledged type=%u id=%lu\n", (unsigned)pendente.tipo,
                        (unsigned long)pendente.identificador);
          envio.ackRecebido = true;
          if (eventos::notificarEntregaConfirmada(pendente.tipo, pendente.identificador)) envio = {};
        } else if (pendente.verificarComunicacao) {
          logSeguro("Connectivity probe result=%d downlink_ack=%d\n",
                        resultado, confirmado ? 1 : 0);
          codigoErro = confirmado ? 0 : resultado;
          const bool repetir = !confirmado && emergenciaSolicitada.load() &&
              tentativasSonda < MAX_TENTATIVAS_SONDA_EM_EMERGENCIA;
          if (repetir) {
            envio.tentou = true;
            envio.ultimaTentativa = millis();
          } else envio = {};
        } else if (!critico && resultado >= RADIOLIB_ERR_NONE) {
          codigoErro = 0;
          logSeguro("Uplink type=%u id=%lu\n", (unsigned)pendente.tipo,
                        (unsigned long)pendente.identificador);
          envio = {};
        } else {
          codigoErro = resultado < 0 ? resultado : RADIOLIB_ERR_RX_TIMEOUT;
          envio.tentou = resultado != RADIOLIB_ERR_UPLINK_UNAVAILABLE || noLoRaWAN.getLastToA() > 0;
          envio.esperaRetry = politicaRede::backoffEnvio(envio.falhas);
          if (envio.falhas < 5 && envio.tentou) ++envio.falhas;
          envio.ultimaTentativa = millis();
          logSeguro("Uplink retained: result=%d ack=%d\n", resultado, confirmado ? 1 : 0);
        }
      }
    }

    uint32_t espera = UINT32_MAX;
    const uint32_t instante = millis();
    const uint32_t airtime = esperarAirtime();
    if (!sessaoAtiva.load()) {
      const int32_t falta = (int32_t)(proximaAdesao - instante);
      espera = std::max(airtime, falta > 0 && adesaoTentada ? (uint32_t)falta : 0U);
    } else {
      for (size_t i = 0; i < pendentes.size(); ++i) {
        const auto& p = pendentes[i];
        if (!p.ocupado) continue;
        if (p.ackRecebido) { espera = std::min(espera, uint32_t(20)); continue; }
        const uint32_t periodo = p.esperaRetry ? p.esperaRetry : configuracao::REPETIR_ENVIO_MS;
        const uint32_t passou = instante - p.ultimaTentativa;
        const uint32_t retry = p.tentou && passou < periodo ? periodo - passou : 0;
        const bool confirmado = entregas::duravel(p.evento.tipo) || p.evento.verificarComunicacao;
        espera = std::min(espera, std::max(retry, esperarAirtime(confirmado)));
        if (i == 0) break; // Mantem a precedencia absoluta das emergencias da Fase 1.
      }
      if (classeCAtiva) espera = std::min(espera, configuracao::POLLING_CLASSE_C_MS);
      if (emergenciaSolicitada.load() != classeCAtiva) {
        const uint32_t passou = instante - ultimaTentativaClasse;
        espera = std::min(espera, classeTentada && passou < 60000 ? 60000 - passou : 0U);
      }
      if (uxQueueMessagesWaiting(filaEmergencia) || uxQueueMessagesWaiting(filaConfirmacao) ||
          uxQueueMessagesWaiting(filaCancelamento) || uxQueueMessagesWaiting(filaSinalPeriodico)) {
        // So acordar de imediato se houver um slot livre para drenar a fila.
        const QueueHandle_t filas[] = {filaEmergencia, filaConfirmacao, filaCancelamento, filaSinalPeriodico};
        for (size_t i = 0; i < pendentes.size(); ++i)
          if (!pendentes[i].ocupado && uxQueueMessagesWaiting(filas[i])) espera = 0;
      }
    }
    ulTaskNotifyTake(pdTRUE, espera == UINT32_MAX ? portMAX_DELAY : pdMS_TO_TICKS(espera));
  }
}

}  // namespace

namespace lorawan {

/**
 * @brief Cria as filas de eventos e inicia a tarefa LoRaWAN.
 * @param diagnosticoUplink Ativa o registo do payload antes de o enviar.
 * @return true se todas as filas e a tarefa foram criadas; false em qualquer falha.
 * @details Filas separadas: emergencia (8), confirmacao reset (8), cancelamento (8),
 * heartbeat (1, overwrite). Mantem stack, prioridade e afinidade; bloqueia em notificacao sem trabalho.
 * @note Chamada por eventos::iniciar() no arranque.
 */
bool iniciar(bool diagnosticoUplink) {
  diagnosticoUplinkAtivo = diagnosticoUplink;
  if (!configurarWatchdogRadio()) {
    Serial.println("Task WDT kept existing timeout; LoRaWAN RX windows may exceed it");
  }

  filaEmergencia = xQueueCreate(8, sizeof(Evento));
  filaConfirmacao = xQueueCreate(8, sizeof(Evento));
  filaCancelamento = xQueueCreate(8, sizeof(Evento));
  filaSinalPeriodico = xQueueCreate(1, sizeof(Evento));
  if (filaEmergencia && filaConfirmacao && filaCancelamento && filaSinalPeriodico &&
      xTaskCreatePinnedToCore(tarefa, "LoRaWAN", configuracao::PILHA_REDE_BYTES,
          nullptr, configuracao::PRIORIDADE_REDE, &referenciaTarefa, 0) == pdPASS) return true;
  for (auto fila : {filaEmergencia, filaConfirmacao, filaCancelamento, filaSinalPeriodico})
    if (fila) vQueueDelete(fila);
  filaEmergencia = filaConfirmacao = filaCancelamento = filaSinalPeriodico = nullptr;
  referenciaTarefa = nullptr;
  return false;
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
  if ((uint8_t)evento.tipo < 1 || (uint8_t)evento.tipo > 5) return false;
  if (!filaEmergencia || !filaConfirmacao || !filaCancelamento || !filaSinalPeriodico) {
    return false;
  }
  if (evento.tipo == TipoEvento::SinalPeriodico) {
    Evento substituido;
    if (xQueueReceive(filaSinalPeriodico, &substituido, 0) == pdTRUE) ++heartbeatsSubstituidos;
    const bool ok = xQueueOverwrite(filaSinalPeriodico, &evento) == pdPASS;
    if (ok && referenciaTarefa) xTaskNotifyGive(referenciaTarefa);
    return ok;
  }

  // Filas distintas: um cancelamento/reset nunca ocupa capacidade de emergencia.
  const size_t prioridade = entregas::classe(evento.tipo);
  const QueueHandle_t filas[] = {filaEmergencia, filaConfirmacao, filaCancelamento};
  if (xQueueSend(filas[prioridade], &evento, 0) == pdPASS) {
    if (referenciaTarefa) xTaskNotifyGive(referenciaTarefa);
    return true;
  }
  if (prioridade == 0) ++recusasEmergencia;
  else if (prioridade == 1) ++recusasConfirmacao;
  else ++recusasCancelamento;
  // false conserva o evento na outbox duravel (ou no retry local do gestor).
  return false;
}

void definirEmergencia(bool ativa) {
  emergenciaSolicitada = ativa;
  if (referenciaTarefa) xTaskNotifyGive(referenciaTarefa);
}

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
  return envios.load();
}

EstatisticasFilas obterEstatisticasFilas() {
  return {recusasEmergencia.load(), recusasConfirmacao.load(), recusasCancelamento.load(),
          heartbeatsSubstituidos.load()};
}

uint32_t margemPilha() { return referenciaTarefa ? uxTaskGetStackHighWaterMark(referenciaTarefa) : 0; }

}  // namespace lorawan
