#include "../../wearable/src/headers/config.h"
#include "../../wearable/src/headers/ecg.h"
#include "../../wearable/src/headers/events.h"
#include "../../wearable/src/headers/gps.h"
#include "../../wearable/src/headers/lorawan.h"

#include <atomic>
#include <esp_random.h>

namespace {

bool iniciou = false;
bool ensaioIniciado = false;
uint32_t ultimoRelatorio = 0;
std::atomic<uint32_t> idEmergencia{0};
std::atomic<uint32_t> enviosAntesDaEmergencia{0};

}  // namespace

// Leituras fictícias para exercitar o codificador sem ligar sensores.
namespace ecg {

LeituraEcg obterLeitura() {
  LeituraEcg leitura;
  leitura.sinalValido = true;
  leitura.bpmValido = true;
  leitura.bpm = 72;
  leitura.bpmReferencia = 70;
  return leitura;
}

uint8_t mediaBpm() { return obterLeitura().bpm; }
void limparMediaBpm() {}

}  // namespace ecg

namespace sensorGps {

LeituraGps obterLeitura() {
  LeituraGps leitura;
  leitura.posicaoValida = true;
  leitura.latitudeE6 = 38722300;
  leitura.longitudeE6 = -9139300;
  leitura.ultimoFixMs = millis() - 2000;
  return leitura;
}

}  // namespace sensorGps

namespace eventos {

bool comandoResetNormalRecebido() {
  // O módulo LoRaWAN já validou a Classe C, o FPort e o conteúdo do comando.
  const uint32_t id = idEmergencia.load();
  if (!id || lorawan::totalEnviados() <= enviosAntesDaEmergencia.load()) {
    Serial.println("RESET_NORMAL ignorado: ainda se aguarda o envio da emergencia de teste.");
    return false;
  }

  Evento confirmacao;
  confirmacao.tipo = TipoEvento::ConfirmacaoResetNormal;
  confirmacao.identificador = id;
  confirmacao.ocorreuMs = millis();
  confirmacao.gps = sensorGps::obterLeitura();
  if (!lorawan::enfileirar(confirmacao)) {
    Serial.println("Falha ao enfileirar a confirmacao. Pode reenviar RESET_NORMAL.");
    return false;
  }

  idEmergencia.store(0);
  Serial.printf("RESET_NORMAL aceite no ensaio. Confirmacao tipo 5 em fila, id=%lu.\n",
                (unsigned long)id);
  return true;  // O módulo real repõe a Classe A e envia a confirmação.
}

}  // namespace eventos

void setup() {
  Serial.begin(115200);
  Serial.println("TESTE LoRaWAN: todos os dados e a emergencia sao ficticios.");
  iniciou = lorawan::iniciar();
  if (!iniciou) {
    Serial.println("Falha ao iniciar a tarefa LoRaWAN.");
    return;
  }

  Evento sonda;
  sonda.tipo = TipoEvento::SinalPeriodico;
  sonda.verificarComunicacao = true;
  iniciou = lorawan::enfileirar(sonda);
  if (!iniciou) {
    Serial.println("Falha ao enfileirar a sonda de arranque.");
    return;
  }
  Serial.println("A aguardar novo join OTAA e ACK da sonda de arranque.");
  Serial.println("Apos o ACK, envie 'e' para iniciar a emergencia de teste.");
}

void loop() {
  delay(20);
  if (!iniciou) {
    return;
  }

  if (Serial.read() == 'e') {
    if (ensaioIniciado) {
      Serial.println("Ja foi pedida uma emergencia neste arranque.");
    } else if (!lorawan::comunicacaoConfirmada() || lorawan::totalEnviados() == 0) {
      Serial.println("A aguardar a conclusao da sonda de arranque e o ACK.");
    } else {
      Evento emergencia;
      emergencia.tipo = TipoEvento::AlarmeAutomatico;
      emergencia.causa = Causa::Queda;
      emergencia.identificador = esp_random() | 0x80000000UL;
      emergencia.ocorreuMs = millis();
      emergencia.gps = sensorGps::obterLeitura();

      enviosAntesDaEmergencia.store(lorawan::totalEnviados());
      idEmergencia.store(emergencia.identificador);
      lorawan::definirEmergencia(true);
      ensaioIniciado = lorawan::enfileirar(emergencia);
      if (ensaioIniciado) {
        Serial.printf("Emergencia de teste em fila, id=%lu. A aguardar Classe C e uplink.\n",
                      (unsigned long)emergencia.identificador);
        Serial.println("Depois de confirmar o uplink na TTN, envie RESET_NORMAL em FPort 4.");
      } else {
        idEmergencia.store(0);
        lorawan::definirEmergencia(false);
        Serial.println("Falha ao enfileirar a emergencia de teste. Repita 'e'.");
      }
    }
  }

  const uint32_t agora = millis();
  if (agora - ultimoRelatorio >= configuracao::PERIODO_DIAGNOSTICO_MS) {
    ultimoRelatorio = agora;
    Serial.printf("Sessao=%s ACK=%s uplinks aceites localmente=%lu erro=%d\n",
                  lorawan::ligadoARede() ? "ativa" : "pendente",
                  lorawan::comunicacaoConfirmada() ? "recebido" : "pendente",
                  (unsigned long)lorawan::totalEnviados(), lorawan::ultimoErro());
  }
}
