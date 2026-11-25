#include "sensores_simulados.h"

#include "../../wearable/src/headers/accelerometer.h"
#include "../../wearable/src/headers/ecg.h"
#include "../../wearable/src/headers/gps.h"

#include <atomic>
#include <utility>

namespace {

constexpr uint8_t BPM_NORMAL = 72;
constexpr uint8_t BPM_ALTERADO = 118;
constexpr uint32_t IDADE_FIX_MS = 2000;
std::atomic<uint8_t> bpmAtual{BPM_NORMAL};
bool quedaPendente = false;
bool alteracaoPendente = false;

}  // namespace

namespace sensoresSimulados {

void definirCenario(Causa causa) {
  quedaPendente = causa == Causa::Queda || causa == Causa::Ambas;
  alteracaoPendente = causa == Causa::Cardiaca || causa == Causa::Ambas;
  bpmAtual.store(alteracaoPendente ? BPM_ALTERADO : BPM_NORMAL);
}

}  // namespace sensoresSimulados

namespace acelerometro {

bool iniciar() { return true; }

// O sketch só gera cenários em monitorização normal.
void definirAtivo(bool) {}

LeituraAcelerometro obterLeitura() {
  LeituraAcelerometro leitura;
  leitura.validado = true;
  leitura.eixosG[2] = 1.0f;
  leitura.magnitudeG = 1.0f;
  return leitura;
}

bool consumirQueda() { return std::exchange(quedaPendente, false); }

}  // namespace acelerometro

namespace ecg {

bool iniciar() { return true; }

LeituraEcg obterLeitura() {
  LeituraEcg leitura;
  leitura.sinalValido = true;
  leitura.bpmValido = true;
  leitura.arranqueConcluido = true;
  leitura.bpm = bpmAtual.load();
  leitura.bpmReferencia = BPM_NORMAL;
  return leitura;
}

bool consumirAlteracaoCardiaca() { return std::exchange(alteracaoPendente, false); }

// Cada cenário mantém o BPM constante, pelo que a média coincide com esse valor.
uint8_t mediaBpm() { return bpmAtual.load(); }
void limparMediaBpm() {}

}  // namespace ecg

namespace sensorGps {

bool iniciar() { return true; }

LeituraGps obterLeitura() {
  LeituraGps leitura;
  leitura.posicaoValida = true;
  leitura.latitudeE6 = 38722300;
  leitura.longitudeE6 = -9139300;
  leitura.idadeFixMs = IDADE_FIX_MS;
  leitura.ultimoFixMs = millis() - IDADE_FIX_MS;
  return leitura;
}

}  // namespace sensorGps
