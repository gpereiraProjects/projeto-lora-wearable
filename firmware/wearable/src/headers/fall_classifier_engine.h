#pragma once

#include <stdint.h>
#include <cmath>
#include "config.h"

namespace fall_ml {

constexpr uint32_t FREQUENCIA_HZ = 100;
constexpr uint16_t TAMANHO_JANELA = 200;
constexpr uint16_t PASSO_AVALIACAO = 25;
constexpr uint8_t NUMERO_FEATURES = 18;
constexpr uint8_t NUMERO_ARVORES = 60;
constexpr float LIMIAR_PROBABILIDADE = 0.5f;
constexpr float LIMIAR_PICO_G = 2.0f;

// Tempo de inicio das tres leituras ADC, micros() modulo 2^32; eixos fisicos
// X/Y/Z em g, com gravidade. A sequencia inclui slots perdidos.
struct Amostra {
  uint32_t instanteUs = 0;
  uint32_t sequencia = 0;
  float eixosG[3] = {};
};

struct ResultadoJanela {
  float probabilidade = 0;
  float picoG = 0;
  uint32_t instanteUs = 0;
  uint32_t sequencia = 0;
  uint16_t indicePico = 0;
  uint8_t consecutivas = 0;
  bool positivo = false;
#if GUARDIAN_FALL_ML_TRACE && GUARDIAN_FALL_ML_MODE != 0
  float cossenoEstatico = 0, normaInicial = 0, normaFinal = 0;
  float quedaLivre = 0, larguraImpacto = 0, energiaImpacto = 0, desvioAposPico = 0;
#endif
};

// Estado da regra de duas janelas; apenas a tarefa ML e proprietaria.
class Confirmacao {
 public:
  void reiniciar() { consecutivas_ = 0; temAnterior_ = false; }
  bool avaliar(bool valido, uint32_t seq, float score, float pico, uint16_t indice, uint8_t& contagem) {
    if (!valido) { reiniciar(); contagem = 0; return false; }
    if (!temAnterior_ || seq - ultimaSequencia_ != PASSO_AVALIACAO) consecutivas_ = 0;
    const bool candidata = std::isfinite(score) && score >= LIMIAR_PROBABILIDADE &&
        pico >= LIMIAR_PICO_G && indice >= 55 && indice <= 140;
    consecutivas_ = candidata ? consecutivas_ + 1 : 0;
    contagem = consecutivas_;
    const bool positivo = consecutivas_ >= 2;
    if (positivo) consecutivas_ = 0;
    ultimaSequencia_ = seq; temAnterior_ = true;
    return positivo;
  }
 private:
  uint32_t ultimaSequencia_ = 0;
  uint8_t consecutivas_ = 0;
  bool temAnterior_ = false;
};

// Motor puro; propriedade exclusiva da tarefa ML. Nunca colocar esta classe
// na stack de uma tarefa: contem os buffers estaticos de 200 amostras.
class Janela {
 public:
  void reiniciar();
  bool adicionar(const Amostra& amostra);
  bool pronta() const;
  bool avaliar(ResultadoJanela& resultado);
  uint16_t tamanho() const { return preenchidas_; }
  uint32_t reinicios() const { return reinicios_; }

 private:
  float circular_[TAMANHO_JANELA][3] = {};
  float ordenada_[TAMANHO_JANELA][3] = {};
  uint32_t instantes_[TAMANHO_JANELA] = {};
  uint32_t ultimaSequencia_ = 0, ultimoInstante_ = 0, reinicios_ = 0;
  uint16_t cabeca_ = 0, preenchidas_ = 0, desdeAvaliacao_ = 0;
  Confirmacao confirmacao_;
  bool primeiraAvaliacao_ = true;
};

// Exposto para comparar vetores golden e substituir somente os headers.
void calcularFeatures(const float (*janela)[3], float* features);
float inferir(const float* features);

}  // namespace fall_ml
