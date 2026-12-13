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
bool impactoInvalido = false;
void avancarAcc() {
  relogioTeste += 10;
  if (relogioTeste > 14500) throw FimTeste{};
  const int pinos[] = {configuracao::PINO_ACELEROMETRO_X, configuracao::PINO_ACELEROMETRO_Y,
                       configuracao::PINO_ACELEROMETRO_Z};
  for (int i = 0; i < 3; ++i) milivoltsTeste[pinos[i]] = lroundf(configuracao::ZERO_ACELEROMETRO_EIXO_MV[i]);
  if (relogioTeste <= 100) return; // Queda livre de pelo menos 80 ms.
  if (relogioTeste == 110) {
    milivoltsTeste[pinos[2]] = lroundf(configuracao::ZERO_ACELEROMETRO_EIXO_MV[2] + 2.5f * configuracao::SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[2]);
    if (impactoInvalido) milivoltsTeste[pinos[2]] = configuracao::MAXIMO_EIXO_ACELEROMETRO_MV + 1;
  } else if (prolongarMovimento && relogioTeste < 11000 && (relogioTeste / 10) % 2) {
    milivoltsTeste[pinos[0]] = lroundf(configuracao::ZERO_ACELEROMETRO_EIXO_MV[0] + configuracao::SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[0]);
  } else milivoltsTeste[pinos[2]] = lroundf(configuracao::ZERO_ACELEROMETRO_EIXO_MV[2] + configuracao::SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[2]);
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
  impactoInvalido = true; relogioTeste = 0;
  const auto lacunasAntes = acelerometro::obterLeitura().lacunas;
  try { tarefaAccTeste(nullptr); } catch (const FimTeste&) {}
  assert(acelerometro::obterLeitura().lacunas > lacunasAntes);
  assert(!acelerometro::consumirQueda()); // Impacto ADC invalido nao alimenta a heuristica.
  std::cout << "Sensores reais: ADC ausente, latch ECG no rollover e prazo global de queda OK\n";
}
