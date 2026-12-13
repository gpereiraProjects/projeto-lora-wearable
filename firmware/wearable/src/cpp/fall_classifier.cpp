#include "../headers/fall_classifier.h"
#include "../headers/config.h"

#if GUARDIAN_FALL_ML_MODE != 0
#include <Arduino.h>
#include <esp_timer.h>
#include <freertos/queue.h>
#include <freertos/task.h>

namespace {
constexpr uint8_t CAPACIDADE_FILA = 32;
struct Entrada { fall_ml::Amostra amostra; uint32_t geracao; };
StaticQueue_t controleFila;
alignas(4) uint8_t memoriaFila[CAPACIDADE_FILA * sizeof(Entrada)];
QueueHandle_t fila = nullptr;
StaticTask_t controleTarefa;
static_assert(configuracao::PILHA_FALL_ML_BYTES % sizeof(StackType_t) == 0, "Alinhamento da stack ML");
alignas(portBYTE_ALIGNMENT) StackType_t pilha[configuracao::PILHA_FALL_ML_BYTES / sizeof(StackType_t)];
TaskHandle_t referenciaTarefa = nullptr;
fall_ml::Janela janela;
fall_ml::Diagnostico estado;
#if GUARDIAN_FALL_ML_TRACE
fall_ml::TraceJanela trace;
#endif
portMUX_TYPE travaEstado = portMUX_INITIALIZER_UNLOCKED;
// Protegidos pelo mesmo portMUX do snapshot. O toolchain Xtensa nao garante
// std::atomic<uint32_t> lock-free; nao chamar libatomic dentro de spinlocks.
uint32_t geracao = 1;
bool ativo = true;
uint64_t instanteResultadoMonotonicoUs = 0;
struct Controle { uint32_t geracao; bool ativo; };
Controle obterControle() {
  portENTER_CRITICAL(&travaEstado);
  const Controle resultado{geracao, ativo};
  portEXIT_CRITICAL(&travaEstado);
  return resultado;
}
#if GUARDIAN_FALL_ML_MODE == 2
uint64_t ultimaQuedaUs = 0;
bool cooldownAtivo = false;
uint32_t sequenciaConsumida = 0;
bool consumida = false;
#endif

void invalidarEstado() {
  // Chamada so com travaEstado; sem ADC, filas, inferencia ou Serial neste lock.
  estado.valido = false;
  estado.positivo = false;
  estado.amostrasJanela = 0;
  estado.geracao = geracao;
}

void tarefa(void*) {
  uint32_t geracaoLocal = 0;
  Entrada entrada;
  for (;;) {
    if (xQueueReceive(fila, &entrada, portMAX_DELAY) != pdTRUE) continue;
    const auto controle = obterControle();
    const uint32_t atual = controle.geracao;
    if (atual != geracaoLocal) {
      janela.reiniciar();
      geracaoLocal = atual;
    }
    if (!controle.ativo || entrada.geracao != atual) continue;
    const bool atrasada = micros() - entrada.amostra.instanteUs > configuracao::IDADE_MAXIMA_AMOSTRA_ML_US;
    if (atrasada) janela.reiniciar();
    else janela.adicionar(entrada.amostra);
    portENTER_CRITICAL(&travaEstado);
    if (atual == geracao) {
      estado.amostrasJanela = janela.tamanho();
      estado.reiniciosJanela = janela.reinicios();
      if (janela.tamanho() < fall_ml::TAMANHO_JANELA) estado.valido = estado.positivo = false;
    }
    portEXIT_CRITICAL(&travaEstado);
    // Drenar o backlog; nunca executar inferencias antigas em rajada.
    if (!janela.pronta() || uxQueueMessagesWaiting(fila)) continue;
    fall_ml::ResultadoJanela resultado;
    const uint32_t inicio = micros();
    const bool valido = janela.avaliar(resultado);
    const uint32_t duracao = micros() - inicio;  // inclui preempcoes
    const uint64_t instantePublicacao = (uint64_t)esp_timer_get_time();
    const uint32_t idadeAmostra = (uint32_t)instantePublicacao - resultado.instanteUs;
    const bool fresco = valido && idadeAmostra <= configuracao::IDADE_MAXIMA_RESULTADO_ML_US;
    if (!fresco) janela.reiniciar();
    portENTER_CRITICAL(&travaEstado);
    if (atual == geracao && ativo) {
      estado.amostrasJanela = janela.tamanho();
      estado.reiniciosJanela = janela.reinicios();
      estado.tempoUltimoUs = duracao;
      if (duracao > estado.tempoMaximoUs) estado.tempoMaximoUs = duracao;
      estado.valido = fresco;
#if GUARDIAN_FALL_ML_TRACE
      // Avaliacoes sem features (janela temporal invalida) nao sao eventos.
      if (valido && (resultado.picoG >= 1.8f || resultado.probabilidade >= 0.5f)) {
        trace.resultado = resultado;
        trace.valido = estado.valido;
        if (trace.eventos != UINT32_MAX) ++trace.eventos;
      }
#endif
      if (estado.valido) {
        ++estado.avaliacoes;
        if (resultado.positivo) ++estado.positivos;
        estado.probabilidade = resultado.probabilidade;
        estado.picoG = resultado.picoG;
        estado.instanteResultadoUs = resultado.instanteUs;
        instanteResultadoMonotonicoUs = instantePublicacao - idadeAmostra;
        estado.sequenciaResultado = resultado.sequencia;
        estado.positivo = resultado.positivo;
      } else estado.positivo = false;
    }
    portEXIT_CRITICAL(&travaEstado);
  }
}
}  // namespace

namespace fall_ml {
#if GUARDIAN_FALL_ML_TRACE
bool consumirTrace(TraceJanela& destino) {
  portENTER_CRITICAL(&travaEstado);
  const bool pendente = trace.eventos != 0;
  if (pendente) { destino = trace; trace.eventos = 0; }
  portEXIT_CRITICAL(&travaEstado);
  return pendente;
}
#endif
bool iniciar() {
  if (referenciaTarefa) return true;
  fila = xQueueCreateStatic(CAPACIDADE_FILA, sizeof(Entrada), memoriaFila, &controleFila);
  if (!fila) return false;
  // No ESP-IDF, a profundidade da stack passada a esta API e em BYTES.
  referenciaTarefa = xTaskCreateStaticPinnedToCore(tarefa, "FallML", configuracao::PILHA_FALL_ML_BYTES,
      nullptr, configuracao::PRIORIDADE_FALL_ML, pilha, &controleTarefa, configuracao::CORE_FALL_ML);
  portENTER_CRITICAL(&travaEstado);
  estado.iniciado = referenciaTarefa != nullptr;
  estado.geracao = geracao;
  portEXIT_CRITICAL(&travaEstado);
  // Conservar o storage estatico, mesmo se a tarefa falhar; nao ha produtor
  // que possa aceder a um handle eliminado nem retry/alocacao em runtime.
  return referenciaTarefa != nullptr;
}

void submeter(const Amostra& amostra) {
  if (!referenciaTarefa) return;
  const auto controle = obterControle();
  if (!controle.ativo) return;
  const Entrada entrada{amostra, controle.geracao};
  if (xQueueSend(fila, &entrada, 0) != pdPASS) {
    portENTER_CRITICAL(&travaEstado);
    ++estado.descartesFila;
    ++geracao;
    invalidarEstado();
    portEXIT_CRITICAL(&travaEstado);
  }
}

void invalidarJanela() {
  portENTER_CRITICAL(&travaEstado);
  ++geracao;
  invalidarEstado();
  portEXIT_CRITICAL(&travaEstado);
}

void definirAtivo(bool valor) {
  portENTER_CRITICAL(&travaEstado);
  ativo = valor;
  ++geracao;
  estado.ativo = valor;
  invalidarEstado();
#if GUARDIAN_FALL_ML_MODE == 2
  cooldownAtivo = consumida = false;
#endif
  portEXIT_CRITICAL(&travaEstado);
}

Diagnostico obterDiagnostico() {
  const uint64_t agora = (uint64_t)esp_timer_get_time();
  portENTER_CRITICAL(&travaEstado);
  // Expiracao monotonicamente em 64 bits: micros() repete a cada ~71 min.
  // O timestamp pode ser ligeiramente posterior a 'agora' se houve publicacao
  // enquanto esperavamos pelo lock; nesse caso o resultado acabou de chegar.
  if (estado.valido && agora >= instanteResultadoMonotonicoUs &&
      agora - instanteResultadoMonotonicoUs > configuracao::IDADE_MAXIMA_RESULTADO_ML_US)
    estado.valido = estado.positivo = false;
  Diagnostico resultado = estado;
  portEXIT_CRITICAL(&travaEstado);
  return resultado;
}

uint32_t margemPilha() { return referenciaTarefa ? uxTaskGetStackHighWaterMark(referenciaTarefa) : 0; }

bool selecionarQueda(bool heuristica) {
#if GUARDIAN_FALL_ML_MODE == 2
  const uint64_t agora = (uint64_t)esp_timer_get_time();
  portENTER_CRITICAL(&travaEstado);
  const bool valido = estado.iniciado && estado.ativo && estado.valido && estado.geracao == geracao &&
      (agora < instanteResultadoMonotonicoUs ||
       agora - instanteResultadoMonotonicoUs <= configuracao::IDADE_MAXIMA_RESULTADO_ML_US);
  bool resultado = heuristica;  // fallback enquanto aquece, perde dados ou falha
  if (valido) {
    resultado = estado.positivo && (!consumida || sequenciaConsumida != estado.sequenciaResultado) &&
        (!cooldownAtivo || agora - ultimaQuedaUs >= configuracao::COOLDOWN_FALL_ML_US);
    if (resultado) { ultimaQuedaUs = agora; cooldownAtivo = consumida = true; sequenciaConsumida = estado.sequenciaResultado; }
  }
  portEXIT_CRITICAL(&travaEstado);
  return resultado;
#else
  return heuristica;
#endif
}
}  // namespace fall_ml

#else
namespace fall_ml {
bool iniciar() { return true; }
void submeter(const Amostra&) {}
void invalidarJanela() {}
void definirAtivo(bool) {}
Diagnostico obterDiagnostico() { return {}; }
uint32_t margemPilha() { return 0; }
bool selecionarQueda(bool heuristica) { return heuristica; }
}  // namespace fall_ml
#endif
