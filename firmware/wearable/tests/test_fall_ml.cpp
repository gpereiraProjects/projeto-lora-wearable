#include "../src/headers/config.h"
#include "../src/headers/fall_classifier.h"
#include <freertos/task.h>
#include <freertos/queue.h>
#include <fstream>
#include <iostream>
#include <limits>
#include <cstdio>

#if GUARDIAN_FALL_ML_MODE != 0
#include "fixtures/fall_ml_golden.h"
static float golden[200][3];
static fall_ml::Janela motor;

static void carregar(const char* caminho) {
  std::ifstream in(caminho);
  assert(in.good());
  std::string linha;
  std::getline(in, linha);
  for (auto& amostra : golden) {
    assert(bool(std::getline(in, linha)));
    assert(std::sscanf(linha.c_str(), "%f,%f,%f", &amostra[0], &amostra[1], &amostra[2]) == 3);
    amostra[0] -= 0.5f; // Transformacao fixa do vetor de referencia, exercita decisao positiva.
  }
}

static fall_ml::Amostra amostra(uint32_t n, uint32_t t, unsigned i) {
  fall_ml::Amostra a;
  a.sequencia = n; a.instanteUs = t;
  for (unsigned eixo = 0; eixo < 3; ++eixo) a.eixosG[eixo] = golden[i % 200][eixo];
  return a;
}

static void testarMotor() {
  float features[19];
  fall_ml::calcularFeatures(golden, features);
  for (unsigned i = 0; i < 19; ++i)
    assert(std::fabs(features[i] - FEATURES_GOLDEN[i]) <= 1e-4f + 1e-5f * std::fabs(FEATURES_GOLDEN[i]));
  assert(std::fabs(fall_ml::inferir(features) - PROBABILIDADE_GOLDEN) < 1e-6f);
  fall_ml::ResultadoJanela r;
  // Janelas incompletas e stride, incluindo rollover de tempo e sequencia.
  uint32_t t = UINT32_MAX - 1000000, seq = UINT32_MAX - 100;
  for (unsigned i = 0; i < 200; ++i) {
    assert(motor.adicionar(amostra(++seq, t += 10000, i)));
    if (i < 199) assert(!motor.avaliar(r));
  }
  assert(motor.avaliar(r));
  assert(r.positivo && std::fabs(r.probabilidade - PROBABILIDADE_GOLDEN) < 1e-6f);
  assert(!motor.avaliar(r));
  for (unsigned i = 0; i < 24; ++i) {
    motor.adicionar(amostra(++seq, t += 10000, i));
    assert(!motor.pronta());
  }
  motor.adicionar(amostra(++seq, t += 10000, 24));
  assert(motor.pronta());
  // Perda, rajada, NaN e deriva de frequencia invalidam a janela.
  motor.adicionar(amostra(seq += 2, t += 10000, 25));
  assert(motor.tamanho() == 1 && !motor.pronta());
  motor.adicionar(amostra(++seq, t += 1000, 26));
  assert(motor.tamanho() == 1);
  auto invalida = amostra(++seq, t += 10000, 27);
  invalida.eixosG[1] = std::numeric_limits<float>::quiet_NaN();
  assert(!motor.adicionar(invalida) && motor.tamanho() == 0);
  for (unsigned i = 0; i < 200; ++i) motor.adicionar(amostra(++seq, t += 11000, i));
  assert(!motor.avaliar(r) && motor.tamanho() == 0);
}

struct FimTeste {};
unsigned produzidas = 0, faseTeste = 0;
uint32_t sequencia = 0;
bool interromperPublicacao = false;
unsigned chamadasMicrosInferencia = 0;

static void intercalarReset() {
  // Chamadas: inicio, fim e instante antes de publicar; simula reset noutra task.
  if (interromperPublicacao && ++chamadasMicrosInferencia == 2) {
    interromperPublicacao = false;
    fall_ml::definirAtivo(false);
  }
}

static void passoWorker(QueueHandle_t fila, uint32_t espera) {
  assert(espera == portMAX_DELAY && profundidadeCriticaTeste == 0);
  if (uxQueueMessagesWaiting(fila)) return;
  auto d = fall_ml::obterDiagnostico();
  if (produzidas == 200) {
    if (faseTeste == 0) {
      assert(d.valido && d.amostrasJanela == 200 && d.positivo);
      assert(std::fabs(d.probabilidade - PROBABILIDADE_GOLDEN) < 1e-6f);
#if GUARDIAN_FALL_ML_MODE == 1
      assert(!fall_ml::selecionarQueda(false));
      assert(fall_ml::selecionarQueda(true));
#else
      assert(fall_ml::selecionarQueda(false));
      assert(!fall_ml::selecionarQueda(false)); // Nao repetir resultado consumido.
#endif
      // Saltar mais de um ciclo de micros() sem ler o diagnostico. Um score
      // de >71 min nao pode ressuscitar como fresco por overflow dos 32 bits.
      relogioTeste += 4294968;
      assert(!fall_ml::obterDiagnostico().valido);
      assert(fall_ml::selecionarQueda(true)); // Resultado expirado: fallback.
      fall_ml::definirAtivo(false);
      assert(!fall_ml::obterDiagnostico().valido);
      auto ignorada = amostra(++sequencia, micros(), 0);
      fall_ml::submeter(ignorada);
      assert(uxQueueMessagesWaiting(fila) == 0);
      fall_ml::definirAtivo(true);
      assert(!fall_ml::obterDiagnostico().valido);
      produzidas = 0; faseTeste = 1;
    } else {
      assert(!d.ativo && !d.valido); // Reset intercalado nunca publica score antigo.
      assert(d.avaliacoes == 1);
      throw FimTeste{};
    }
  }
  if (faseTeste == 1 && produzidas == 199) {
    assert(!d.valido && d.amostrasJanela == 199);
    // Ativar depois das chamadas micros() usadas para criar a amostra e verificar atraso.
    // O hook sera armado apos submeter, e conta obter atraso + inicio + fim.
  }
  relogioTeste += 10;
  auto a = amostra(++sequencia, micros(), produzidas);
  fall_ml::submeter(a);
  ++produzidas;
  if (faseTeste == 1 && produzidas == 200) {
    interromperPublicacao = true;
    chamadasMicrosInferencia = 0;
  }
}

static void testarTarefa() {
  // Falha de criacao conserva a heuristica, sem recurso dinamico novo.
  falharTarefaEstaticaTeste = true;
  assert(!fall_ml::iniciar());
  assert(fall_ml::selecionarQueda(true));
  falharTarefaEstaticaTeste = false;
  assert(fall_ml::iniciar());
  assert(pilhaMlTeste == 4096 && prioridadeMlTeste == 1 && coreMlTeste == 0);
  // Saturar a fila antes de deixar o worker executar; deve invalidar todos os antigos.
  for (unsigned i = 0; i < 33; ++i) fall_ml::submeter(amostra(++sequencia, 0, i));
  assert(fall_ml::obterDiagnostico().descartesFila == 1);
  assert(!fall_ml::obterDiagnostico().valido);
  passoReceberFilaTeste = passoWorker;
  passoMicrosTeste = intercalarReset;
  try { tarefaMlTeste(nullptr); } catch (const FimTeste&) {}
  passoMicrosTeste = nullptr;
  passoReceberFilaTeste = nullptr;
  assert(profundidadeCriticaTeste == 0);
}
#endif

int main(int argc, char** argv) {
#if GUARDIAN_FALL_ML_MODE == 0
  (void)argc; (void)argv;
  assert(fall_ml::iniciar());
  assert(fall_ml::selecionarQueda(true) && !fall_ml::selecionarQueda(false));
  assert(!fall_ml::obterDiagnostico().iniciado && fall_ml::margemPilha() == 0);
#else
  assert(argc == 2);
  carregar(argv[1]);
  testarMotor();
  testarTarefa();
#endif
  std::cout << "FallML modo " << GUARDIAN_FALL_ML_MODE << ": golden Python, continuidade, fila, pausa/reset e fallback OK\n";
}
