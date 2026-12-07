#include "../src/headers/adc_lock.h"
#include "../src/headers/accelerometer.h"
#include "../src/headers/ecg.h"
#include "../src/headers/config.h"
#include <freertos/task.h>
#include <iostream>
#include <esp_timer.h>

SemaphoreHandle_t mutexAdcSensores = nullptr;
struct FimTeste {};
int passoEcg = 0;
void avancarEcg() {
  switch (passoEcg++) {
    case 0: relogioTeste = 9999; notificacoesTeste = 3; break;
    case 1: assert(!ecg::obterLeitura().arranqueConcluido);
      assert(ecg::obterLeitura().notificacoesPerdidas == 2);
      relogioTeste = 10000; notificacoesTeste = 1; timeoutAdcTeste = true; break;
    case 2: assert(ecg::obterLeitura().arranqueConcluido);
      assert(ecg::obterLeitura().timeoutsAdc == 1);
      timeoutAdcTeste = false; relogioTeste = 0; break;
    default: assert(ecg::obterLeitura().arranqueConcluido); throw FimTeste{};
  }
}

bool prolongarMovimento = true;
void avancarAcc() {
  relogioTeste += 10;
  if (relogioTeste > 14500) throw FimTeste{};
  for (int pino : {configuracao::PINO_ACELEROMETRO_X, configuracao::PINO_ACELEROMETRO_Y,
                   configuracao::PINO_ACELEROMETRO_Z}) milivoltsTeste[pino] = 1650;
  if (relogioTeste <= 100) return; // Queda livre de pelo menos 80 ms.
  if (relogioTeste == 110) {
    milivoltsTeste[configuracao::PINO_ACELEROMETRO_Z] = 2475; // Impacto de 2,5 g.
  } else if (prolongarMovimento && relogioTeste < 11000 && (relogioTeste / 10) % 2) {
    milivoltsTeste[configuracao::PINO_ACELEROMETRO_X] = 1980;
  } else milivoltsTeste[configuracao::PINO_ACELEROMETRO_Z] = 1980;
}

int main() {
  assert(!ecg::iniciar() && !acelerometro::iniciar()); // Sem ADC, nunca tocar num mutex nulo.
  mutexAdcSensores = (void*)1;
  resultadoTimerTeste = -1;
  assert(!ecg::iniciar() && ecg::margemPilha() == 0);
  assert(tarefasEliminadasTeste == 1 && mutexEliminadosTeste == 1);
  resultadoTimerTeste = 0;
  assert(ecg::iniciar());
  passoNotificacaoTeste = avancarEcg;
  try { tarefaEcgTeste(nullptr); } catch (const FimTeste&) {}
  assert(ecg::obterLeitura().arranqueConcluido);

  assert(acelerometro::iniciar());
  relogioTeste = 0; passoPeriodoTeste = avancarAcc;
  bool retomou = false;
  static bool* retomouTeste;
  retomouTeste = &retomou;
  acelerometro::definirAtivo(false);
  passoNotificacaoTeste = [] { *retomouTeste = true; acelerometro::definirAtivo(true); };

  try { tarefaAccTeste(nullptr); } catch (const FimTeste&) {}
  assert(retomou);
  assert(!acelerometro::consumirQueda()); // Nao confirmar impacto antigo depois de 10 s de movimento.
  prolongarMovimento = false; relogioTeste = 0;
  try { tarefaAccTeste(nullptr); } catch (const FimTeste&) {}
  assert(acelerometro::consumirQueda()); // Impacto seguido de 3 s imovel continua detetado.
  std::cout << "Sensores reais: ADC ausente, latch ECG no rollover e prazo global de queda OK\n";
}
