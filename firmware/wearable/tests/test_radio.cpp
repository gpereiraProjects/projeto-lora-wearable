// Executa o ciclo LoRaWAN real, simulando exclusivamente transporte e sensores.
#include "../src/headers/types.h"
#include "../src/headers/lorawan.h"
#include "../src/headers/events.h"
#include <vector>
#include <iostream>

std::vector<std::pair<TipoEvento, uint32_t>> acks;
unsigned pedidos = 0;
bool recusarPrimeiroAck = true;
namespace eventos {
bool comandoResetNormalRecebido() { ++pedidos; return true; }
bool notificarEntregaConfirmada(TipoEvento tipo, uint32_t id) {
  if (tipo == TipoEvento::SosManual && id == 42 && recusarPrimeiroAck) {
    recusarPrimeiroAck = false; return false; // Mailbox momentaneamente cheia.
  }
  acks.emplace_back(tipo, id); return true;
}
}
namespace ecg {
LeituraEcg obterLeitura() { LeituraEcg l; l.sinalValido = l.bpmValido = true; return l; }
uint8_t mediaBpm() { return 78; }
void limparMediaBpm() {}
}
namespace sensorGps { LeituraGps obterLeitura() { return {}; } }

#include "../src/cpp/lorawan.cpp"

struct FimTeste {};
std::vector<int> tipos;
Evento criar(TipoEvento tipo, uint32_t id) {
  Evento e; e.tipo = tipo; e.identificador = id;
  return e;
}
int16_t transmitir(const uint8_t* carga, bool confirmado, uint8_t* dados,
                  size_t* tamanho, LoRaWANEvent_t* downlink) {
  const int tipo = carga[1]; tipos.push_back(tipo);
  assert(!(carga[3] & 2) && carga[20] == 0 && carga[21] == 0); // Media 78, referencia zero.
  assert(confirmado == (tipo == 1 || tipo == 5));
  if (tipos.size() == 1) {
    assert(tipo == 4 && relogioTeste >= 100); assert(lorawan::enfileirar(criar(TipoEvento::Cancelamento, 41)));
    sessaoTeste = false;
    return RADIOLIB_ERR_NETWORK_NOT_JOINED;
  }
  if (tipos.size() == 2) {
    assert(tipo == 3);
    assert(lorawan::enfileirar(criar(TipoEvento::SosManual, 42)));
    assert(lorawan::enfileirar(criar(TipoEvento::ConfirmacaoResetNormal, 42)));
    return -6;
  }
  if (tipos.size() == 3) {
    assert(tipo == 1);
    std::memcpy(dados, "RESET_NORMAL", 12); *tamanho = 12; downlink->fPort = 4;
  }
  if (tipos.size() == 4) {
    assert(tipo == 5);
    assert(lorawan::enfileirar(criar(TipoEvento::SosManual, 43)));
    return 0; // Sem ACK: tipo 5 nao pode ser descartado.
  }
  if (tipos.size() == 5) { assert(tipo == 1); relogioTeste += 65000; sessaoTeste = false; }
  if (tipos.size() == 6) assert(tipo == 5); // Retry da confirmacao conserva ID.
  downlink->confirming = true;
  return 1;
}
void esperar(uint32_t ms) {
  // Mantem exatamente o polling contratado (sem alteracoes energeticas).
  assert(ms <= 20 || (tipos.empty() && ms <= 100));
  relogioTeste += ms;
  if (tipos.size() == 6) throw FimTeste{};
}
int main() {
  assert(lorawan::iniciar());
  lorawan::definirEmergencia(true);
  assert(lorawan::enfileirar(criar(TipoEvento::SinalPeriodico, 0)));
  tempoAirtimeTeste = 100;
  transmitirTeste = transmitir; passoEsperaTeste = esperar;
  try { tarefa(nullptr); } catch (const FimTeste&) {}
  assert((tipos == std::vector<int>{4, 3, 1, 5, 1, 5}));
  assert(joinsTeste >= 3 && noLoRaWAN.duty && noLoRaWAN.espera);
  assert(pedidos == 1 && emergenciaSolicitada.load()); // Radio apenas sinalizou; nao repos.
  assert((acks == std::vector<std::pair<TipoEvento, uint32_t>>{
      {TipoEvento::SosManual, 42}, {TipoEvento::SosManual, 43},
      {TipoEvento::ConfirmacaoResetNormal, 42}}));
  for (int i = 0; i < 8; ++i) {
    assert(lorawan::enfileirar(criar(TipoEvento::SosManual, 100 + i)));
    assert(lorawan::enfileirar(criar(TipoEvento::ConfirmacaoResetNormal, 100 + i)));
  }
  assert(!lorawan::enfileirar(criar(TipoEvento::SosManual, 200)));
  assert(!lorawan::enfileirar(criar(TipoEvento::ConfirmacaoResetNormal, 200)));
  assert(lorawan::enfileirar(criar(TipoEvento::SinalPeriodico, 0)));
  assert(lorawan::enfileirar(criar(TipoEvento::SinalPeriodico, 0)));
  const auto estatisticas = lorawan::obterEstatisticasFilas();
  assert(estatisticas.recusasEmergencia == 1 && estatisticas.recusasConfirmacao == 1 &&
         estatisticas.heartbeatsSubstituidos == 1);
  // Classe A sem filas/pendentes bloqueia sem polling.
  for (auto fila : {filaEmergencia, filaConfirmacao, filaCancelamento, filaSinalPeriodico}) {
    Evento ignorado;
    while (xQueueReceive(fila, &ignorado, 0) == pdTRUE) {}
  }
  emergenciaSolicitada = false;
  passoEsperaTeste = [](uint32_t espera) { assert(espera == portMAX_DELAY); throw FimTeste{}; };
  try { tarefa(nullptr); } catch (const FimTeste&) {}
  passoEsperaTeste = nullptr;

  // Gate fisico protege tambem repeticoes internas e reserva o cooldown antes de TX.
  orcamento.proximoUs = 0;
  RadioModeConfig_t cfg{}; cfg.transmit.len = 37;
  assert(radio.stageMode(RADIOLIB_RADIO_MODE_TX, &cfg) == 0);
  assert(radio.launchMode() == 0);
  assert(orcamento.restante(esp_timer_get_time()) >= politicaRede::intervaloAirtime(toaTeste));
  assert(radio.stageMode(RADIOLIB_RADIO_MODE_TX, &cfg) == RADIOLIB_ERR_UPLINK_UNAVAILABLE);
  relogioTeste += orcamento.restante(esp_timer_get_time());
  nvsTeste::grava = false;
  assert(radio.stageMode(RADIOLIB_RADIO_MODE_TX, &cfg) == -32000 && falhaOrcamento);
  nvsTeste::grava = true;
  passoDelayTeste = [](uint32_t ms) { relogioTeste += ms; };
  const uint32_t inicio = millis();
  // DIO pendente nao termina uma espera temporal com o radio em sleep.
  modoRadioTeste = RADIOLIB_SX127X_SLEEP;
  saidasTeste[configuracao::PINO_LORA_DIO0] = 1;
  const unsigned leiturasAntes = leiturasModoRadioTeste;
  esperarRadio(50);
  assert(millis() - inicio >= 50 && millis() - inicio <= 51);
  assert(leiturasModoRadioTeste == leiturasAntes + 1);
  if (!configuracao::DEMONSTRACAO) {
    const uint8_t cabecalho = 0x80;
    cfg.transmit.data = &cabecalho;
    for (unsigned i = 0; i < 10; ++i) {
      assert(radio.stageMode(RADIOLIB_RADIO_MODE_TX, &cfg) == 0);
      assert(radio.launchMode() == 0);
      relogioTeste += orcamento.restante(esp_timer_get_time());
    }
    assert(confirmadosJanela == 10 && esperarAcks() > 0);
    assert(radio.stageMode(RADIOLIB_RADIO_MODE_TX, &cfg) == RADIOLIB_ERR_UPLINK_UNAVAILABLE);
  }
  modoRadioTeste = 1; // TX ja terminou e o chip voltou a standby antes do callback.
  saidasTeste[configuracao::PINO_LORA_DIO0] = 1;
  const uint32_t comIrq = millis();
  esperarRadio(1000);
  assert(millis() == comIrq); // Nao atrasar o timestamp TxDone nem as janelas RX.
  assert(leiturasModoRadioTeste == leiturasAntes + 2);
  for (int modo : {RADIOLIB_SX127X_TX, RADIOLIB_SX127X_RXCONTINUOUS, RADIOLIB_SX127X_RXSINGLE}) {
    modoRadioTeste = modo;
    saidasTeste[configuracao::PINO_LORA_DIO0] = 0;
    saidasTeste[configuracao::PINO_LORA_DIO1] = 1;
    const uint32_t antes = millis();
    esperarRadio(1000);
    assert(millis() == antes); // DIO1 tambem deve interromper TX/RX de imediato.
  }
  std::cout << "Radio real: prioridade SOS, retry tipo 5, ACK, BPM e handoff RESET_NORMAL OK\n";
}
