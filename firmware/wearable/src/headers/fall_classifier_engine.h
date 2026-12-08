#pragma once

#include <stdint.h>

namespace fall_ml {

constexpr uint32_t FREQUENCIA_HZ = 100;
constexpr uint16_t TAMANHO_JANELA = 200;
constexpr uint16_t PASSO_AVALIACAO = 25;
constexpr uint8_t NUMERO_FEATURES = 19;
constexpr uint8_t NUMERO_ARVORES = 60;
constexpr float LIMIAR_PROBABILIDADE = 0.8f;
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
  bool positivo = false;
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
  bool primeiraAvaliacao_ = true;
};

// Exposto para comparar vetores golden e substituir somente os headers.
void calcularFeatures(const float (*janela)[3], float* features);
float inferir(const float* features);

}  // namespace fall_ml
