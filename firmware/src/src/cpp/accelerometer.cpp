#include "../headers/accelerometer.h"

#include "../headers/adc_lock.h"
#include "../headers/config.h"

#include <freertos/task.h>
#include <math.h>

namespace {

SemaphoreHandle_t mutexEstado = nullptr;
LeituraAcelerometro estado;
bool quedaPendente = false;

enum class Fase { Normal, BaixaGravidade, Impacto, Imobilidade, Espera } fase = Fase::Normal;

uint32_t inicioFase = 0;
uint32_t inicioBaixaGravidade = 0;
uint32_t ultimaAmostra = 0;
uint32_t inicioImobilidade = 0;
float mediaImobilidade = 0;
float eixosImobilidade[3] = {};
float eixosAnteriores[3] = {};
float intensidadeMovimento = 0;
bool temAmostraAnterior = false;

// Amostra os três eixos e aplica as fases de deteção de queda.
void tarefa(void*) {
  TickType_t proximoDespertar = xTaskGetTickCount();

  for (;;) {
    vTaskDelayUntil(&proximoDespertar, pdMS_TO_TICKS(configuracao::PERIODO_ACELEROMETRO_MS));
    uint32_t agora = millis();
    uint16_t milivolts[3];

    if (xSemaphoreTake(mutexAdcSensores, pdMS_TO_TICKS(3)) != pdTRUE) {
      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      ++estado.lacunas;
      xSemaphoreGive(mutexEstado);
      continue;
    }

    milivolts[0] = analogReadMilliVolts(configuracao::PINO_ACELEROMETRO_X);
    milivolts[1] = analogReadMilliVolts(configuracao::PINO_ACELEROMETRO_Y);
    milivolts[2] = analogReadMilliVolts(configuracao::PINO_ACELEROMETRO_Z);
    xSemaphoreGive(mutexAdcSensores);

    if (ultimaAmostra && agora - ultimaAmostra > configuracao::PERIODO_ACELEROMETRO_MS * 3) {
      fase = Fase::Normal;
      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      ++estado.lacunas;
      xSemaphoreGive(mutexEstado);
    }
    ultimaAmostra = agora;

    float eixos[3];
    for (int indice = 0; indice < 3; ++indice) {
      eixos[indice] = (milivolts[indice] - configuracao::ZERO_ACELEROMETRO_MV) /
                 configuracao::SENSIBILIDADE_ACELEROMETRO_MV_G;
    }
    float magnitudeG =
        sqrtf(eixos[0] * eixos[0] + eixos[1] * eixos[1] + eixos[2] * eixos[2]);

    if (temAmostraAnterior) {
      float somaQuadradosVariacao = 0;
      for (int indice = 0; indice < 3; ++indice) {
        float delta = eixos[indice] - eixosAnteriores[indice];
        somaQuadradosVariacao += delta * delta;
      }
      intensidadeMovimento = 0.9f * intensidadeMovimento + 0.1f * sqrtf(somaQuadradosVariacao);
    }

    for (int indice = 0; indice < 3; ++indice) {
      eixosAnteriores[indice] = eixos[indice];
    }
    temAmostraAnterior = true;
    bool emMovimento = intensidadeMovimento > configuracao::LIMIAR_MOVIMENTO_G;

    switch (fase) {
      case Fase::Normal:
        if (magnitudeG < configuracao::LIMIAR_QUEDA_LIVRE_G) {
          fase = Fase::BaixaGravidade;
          inicioBaixaGravidade = agora;
        }
        break;

      case Fase::BaixaGravidade:
        if (magnitudeG >= configuracao::LIMIAR_QUEDA_LIVRE_G) {
          if (agora - inicioBaixaGravidade >= configuracao::DURACAO_QUEDA_LIVRE_MS) {
            if (magnitudeG >= configuracao::LIMIAR_IMPACTO_G) {
              fase = Fase::Imobilidade;
              inicioImobilidade = 0;
            } else {
              fase = Fase::Impacto;
              inicioFase = agora;
            }
          } else {
            fase = Fase::Normal;
          }
        }
        break;

      case Fase::Impacto:
        if (magnitudeG >= configuracao::LIMIAR_IMPACTO_G) {
          fase = Fase::Imobilidade;
          inicioImobilidade = 0;
        } else if (agora - inicioFase > configuracao::JANELA_IMPACTO_MS) {
          fase = Fase::Normal;
        }
        break;

      case Fase::Imobilidade:
        if (!inicioImobilidade) {
          inicioImobilidade = agora;
          mediaImobilidade = magnitudeG;
          for (int indice = 0; indice < 3; ++indice) {
            eixosImobilidade[indice] = eixos[indice];
          }
        }

        // Cada eixo é verificado: um movimento pode preservar a norma perto de 1 g.
        if (fabsf(magnitudeG - 1.0f) > 0.2f ||
            fabsf(magnitudeG - mediaImobilidade) > configuracao::VARIACAO_IMOBILIDADE_G ||
            fabsf(eixos[0] - eixosImobilidade[0]) > configuracao::VARIACAO_IMOBILIDADE_G ||
            fabsf(eixos[1] - eixosImobilidade[1]) > configuracao::VARIACAO_IMOBILIDADE_G ||
            fabsf(eixos[2] - eixosImobilidade[2]) > configuracao::VARIACAO_IMOBILIDADE_G) {
          inicioImobilidade = agora;
          mediaImobilidade = magnitudeG;
          for (int indice = 0; indice < 3; ++indice) {
            eixosImobilidade[indice] = eixos[indice];
          }
        } else {
          mediaImobilidade = 0.98f * mediaImobilidade + 0.02f * magnitudeG;
          for (int indice = 0; indice < 3; ++indice) {
            eixosImobilidade[indice] = 0.98f * eixosImobilidade[indice] + 0.02f * eixos[indice];
          }
        }

        if (agora - inicioImobilidade >= configuracao::DURACAO_IMOBILIDADE_MS) {
          xSemaphoreTake(mutexEstado, portMAX_DELAY);
          quedaPendente = true;
          estado.queda = true;
          xSemaphoreGive(mutexEstado);
          fase = Fase::Espera;
          inicioFase = agora;
        }
        break;

      case Fase::Espera:
        if (agora - inicioFase >= configuracao::ESPERA_APOS_QUEDA_MS) {
          fase = Fase::Normal;
        }
        break;
    }

    xSemaphoreTake(mutexEstado, portMAX_DELAY);
    estado.magnitudeG = magnitudeG;
    estado.emMovimento = emMovimento;
    estado.ultimaAmostraMs = agora;
    ++estado.amostras;
    xSemaphoreGive(mutexEstado);
  }
}

}  // namespace

namespace acelerometro {

// Configura os canais ADC e inicia a amostragem no núcleo 0.
bool iniciar() {
  mutexEstado = xSemaphoreCreateMutex();
  if (!mutexEstado) {
    return false;
  }

  analogSetPinAttenuation(configuracao::PINO_ACELEROMETRO_X, ADC_11db);
  analogSetPinAttenuation(configuracao::PINO_ACELEROMETRO_Y, ADC_11db);
  analogSetPinAttenuation(configuracao::PINO_ACELEROMETRO_Z, ADC_11db);

  return xTaskCreatePinnedToCore(tarefa, "ADXL335", configuracao::PILHA_ACELEROMETRO_BYTES, nullptr,
                                 configuracao::PRIORIDADE_ACELEROMETRO, nullptr, 0) == pdPASS;
}

// Copia o último estado protegido pelo mutex da tarefa.
LeituraAcelerometro obterLeitura() {
  LeituraAcelerometro resultado;
  if (!mutexEstado) {
    return resultado;
  }

  xSemaphoreTake(mutexEstado, portMAX_DELAY);
  resultado = estado;
  xSemaphoreGive(mutexEstado);
  return resultado;
}

// Devolve a queda pendente uma única vez.
bool consumirQueda() {
  if (!mutexEstado) {
    return false;
  }

  xSemaphoreTake(mutexEstado, portMAX_DELAY);
  bool resultado = quedaPendente;
  quedaPendente = false;
  estado.queda = false;
  xSemaphoreGive(mutexEstado);
  return resultado;
}

}  // namespace acelerometro
