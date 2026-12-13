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
static float golden[225][3];
static fall_ml::Janela motor;

static void carregar(const char* caminho) {
  std::ifstream in(caminho);
  assert(in.good());
  std::string linha;
  std::getline(in, linha);
  for (auto& amostra : golden) {
    assert(bool(std::getline(in, linha)));
    assert(std::sscanf(linha.c_str(), "%f,%f,%f", &amostra[0], &amostra[1], &amostra[2]) == 3);
  }
}

static fall_ml::Amostra amostra(uint32_t n, uint32_t t, unsigned i) {
  fall_ml::Amostra a;
  a.sequencia = n; a.instanteUs = t;
  for (unsigned eixo = 0; eixo < 3; ++eixo) a.eixosG[eixo] = golden[i % 225][eixo];
  return a;
}

static void testarConfirmacao() {
  fall_ml::Confirmacao c; uint8_t n = 0;
  for (unsigned p : {54u, 141u}) {
    c.reiniciar(); assert(!c.avaliar(true, 100, 0.9f, 2.1f, p, n) && n == 0);
  }
  for (unsigned p : {55u, 140u}) {
    c.reiniciar(); assert(!c.avaliar(true, 100, 0.9f, 2.1f, p, n) && n == 1);
    assert(c.avaliar(true, 125, 0.9f, 2.1f, p, n) && n == 2);
  }
  c.reiniciar(); assert(!c.avaliar(true, 100, 0.9f, 2.1f, 100, n) && n == 1);
  assert(!c.avaliar(true, 125, 0.1f, 2.1f, 100, n) && n == 0);
  assert(!c.avaliar(true, 150, 0.9f, 2.1f, 100, n) && n == 1);
  assert(!c.avaliar(true, 200, 0.9f, 2.1f, 100, n) && n == 1);
  assert(!c.avaliar(false, 225, 0.9f, 2.1f, 100, n) && n == 0);
  assert(!c.avaliar(true, 250, 0.9f, 2.1f, 100, n) && n == 1);
  assert(c.avaliar(true, 275, 0.9f, 2.1f, 100, n) && n == 2);
}

static void testarMotor() {
  float features[18];
  fall_ml::calcularFeatures(golden, features);
  for (unsigned i = 0; i < 18; ++i)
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
  assert(!r.positivo && r.consecutivas == 1 && std::fabs(r.probabilidade - PROBABILIDADE_GOLDEN) < 1e-6f);
#if GUARDIAN_FALL_ML_TRACE
  unsigned pico = 0;
  for (unsigned i = 1; i < 200; ++i) {
    auto mag = [](unsigned j) { return std::sqrt(golden[j][0]*golden[j][0] + golden[j][1]*golden[j][1] + golden[j][2]*golden[j][2]); };
    if (mag(i) > mag(pico)) pico = i;
  }
  assert(r.indicePico == pico && std::fabs(r.cossenoEstatico - features[8]) < 1e-6f);
  assert(std::fabs(r.normaInicial - features[9]) < 1e-6f && std::fabs(r.desvioAposPico - features[16]) < 1e-6f);
#endif
  assert(!motor.avaliar(r));
  for (unsigned i = 0; i < 24; ++i) {
    motor.adicionar(amostra(++seq, t += 10000, 200+i));
    assert(!motor.pronta());
  }
  motor.adicionar(amostra(++seq, t += 10000, 224));
  assert(motor.pronta());
  assert(motor.avaliar(r) && r.positivo && r.consecutivas == 2);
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
  if ((faseTeste == 0 && produzidas == 225) || (faseTeste == 1 && produzidas == 200)) {
    if (faseTeste == 0) {
      assert(d.valido && d.amostrasJanela == 200 && d.positivo);
      assert(std::fabs(d.probabilidade - PROBABILIDADE_GOLDEN) < 1e-6f);
#if GUARDIAN_FALL_ML_TRACE
      fall_ml::TraceJanela trace;
      assert(fall_ml::consumirTrace(trace) && trace.eventos == 2 && trace.valido);
      assert(trace.resultado.positivo && trace.resultado.sequencia == sequencia);
      assert(std::fabs(trace.resultado.probabilidade - PROBABILIDADE_GOLDEN) < 1e-6f);
      assert(!fall_ml::consumirTrace(trace));
#endif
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
      assert(d.avaliacoes == 2);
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
  testarConfirmacao();
  testarMotor();
  testarTarefa();
#endif
  std::cout << "FallML modo " << GUARDIAN_FALL_ML_MODE << ": golden Python, continuidade, fila, pausa/reset e fallback OK\n";
}
