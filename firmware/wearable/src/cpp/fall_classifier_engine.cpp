#include "../headers/config.h"
#include "../headers/fall_classifier_engine.h"

#if GUARDIAN_FALL_ML_MODE != 0
#include <math.h>
#include <stdint.h>

// Manter os dois headers canonicos byte a byte; limitar a sua API e macros
// a esta unidade de traducao. Nao incluem Arduino nem perifericos.
namespace modeloCanonico {
#include "../headers/fall_ml/fall_features.h"
#include "../headers/fall_ml/fall_model.h"
static_assert(FS == fall_ml::FREQUENCIA_HZ && WIN == fall_ml::TAMANHO_JANELA, "Contrato temporal ML alterado");
static_assert(N_FEATURES == fall_ml::NUMERO_FEATURES && N_TREES == fall_ml::NUMERO_ARVORES, "Contrato do modelo alterado");
static_assert(FALL_MODEL_THRESHOLD == fall_ml::LIMIAR_PROBABILIDADE, "Limiar do modelo nao coincide");
}  // namespace modeloCanonico
#undef FS
#undef WIN
#undef N_FEATURES
#undef N_TREES
#undef FALL_PEAK_G
#undef FALL_MODEL_THRESHOLD

static_assert(configuracao::PERIODO_ACELEROMETRO_MS * fall_ml::FREQUENCIA_HZ == 1000, "ML requer ADXL335 a 100 Hz");

namespace fall_ml {

void calcularFeatures(const float (*janela)[3], float* features) {
  modeloCanonico::computeFeatures(janela, features);
}

float inferir(const float* features) { return modeloCanonico::fallPredict(features); }

void Janela::reiniciar() {
  cabeca_ = preenchidas_ = desdeAvaliacao_ = 0;
  primeiraAvaliacao_ = true;
  confirmacao_.reiniciar();
  ++reinicios_;
}

bool Janela::adicionar(const Amostra& amostra) {
  for (float eixo : amostra.eixosG) {
    if (!isfinite(eixo) || fabsf(eixo) > 16.0f) {
      reiniciar();
      return false;
    }
  }
  if (preenchidas_) {
    const uint32_t intervalo = amostra.instanteUs - ultimoInstante_;
    if (amostra.sequencia - ultimaSequencia_ != 1 || intervalo < 5000 || intervalo > 15000)
      reiniciar();
  }
  for (uint8_t eixo = 0; eixo < 3; ++eixo) circular_[cabeca_][eixo] = amostra.eixosG[eixo];
  instantes_[cabeca_] = amostra.instanteUs;
  cabeca_ = (cabeca_ + 1) % TAMANHO_JANELA;
  if (preenchidas_ < TAMANHO_JANELA) ++preenchidas_;
  if (preenchidas_ == TAMANHO_JANELA && desdeAvaliacao_ < PASSO_AVALIACAO) ++desdeAvaliacao_;
  ultimaSequencia_ = amostra.sequencia;
  ultimoInstante_ = amostra.instanteUs;
  return true;
}

bool Janela::pronta() const {
  return preenchidas_ == TAMANHO_JANELA && (primeiraAvaliacao_ || desdeAvaliacao_ >= PASSO_AVALIACAO);
}

bool Janela::avaliar(ResultadoJanela& resultado) {
  if (!pronta()) return false;
  const uint32_t duracao = ultimoInstante_ - instantes_[cabeca_];
  // 199 intervalos; tolerancia total +/-50 ms impede deriva sistematica.
  constexpr uint32_t esperado = (TAMANHO_JANELA - 1) * (1000000 / FREQUENCIA_HZ);
  if (duracao < esperado - 50000 || duracao > esperado + 50000) {
    reiniciar();
    return false;
  }
  for (uint16_t i = 0; i < TAMANHO_JANELA; ++i)
    for (uint8_t eixo = 0; eixo < 3; ++eixo)
      ordenada_[i][eixo] = circular_[(cabeca_ + i) % TAMANHO_JANELA][eixo];
  float features[NUMERO_FEATURES];
  resultado.indicePico = modeloCanonico::computeFeatures(ordenada_, features);
  resultado.probabilidade = inferir(features);
  resultado.picoG = features[2];
  resultado.instanteUs = ultimoInstante_;
  resultado.sequencia = ultimaSequencia_;
  const bool valida = isfinite(resultado.probabilidade) && resultado.probabilidade >= 0 && resultado.probabilidade <= 1;
  if (!valida) { reiniciar(); return false; }
  resultado.positivo = confirmacao_.avaliar(valida, ultimaSequencia_, resultado.probabilidade,
      resultado.picoG, resultado.indicePico, resultado.consecutivas);
#if GUARDIAN_FALL_ML_TRACE
  resultado.cossenoEstatico = features[8]; resultado.normaInicial = features[9]; resultado.normaFinal = features[10];
  resultado.quedaLivre = features[11]; resultado.larguraImpacto = features[12];
  resultado.energiaImpacto = features[13]; resultado.desvioAposPico = features[16];
#endif
  primeiraAvaliacao_ = false;
  desdeAvaliacao_ = 0;
  return true;
}

}  // namespace fall_ml
#endif
