#include "../headers/accelerometer.h"

#include "../headers/adc_lock.h"
#include "../headers/config.h"
#include "../headers/fall_classifier.h"

#include <freertos/task.h>
#include <math.h>
#include <atomic>

namespace {

SemaphoreHandle_t mutexEstado = nullptr;
TaskHandle_t referenciaTarefa = nullptr;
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
std::atomic<bool> amostragemAtiva{true};

struct ValidacaoAcelerometro {
  bool confirmada = false;
  uint8_t amostras = 0;
  float somaMagnitude = 0;
  float minimos[3] = {};
  float maximos[3] = {};

  void reiniciarJanela() {
    amostras = 0;
    somaMagnitude = 0;
  }

  void observar(const uint16_t (&milivolts)[3], const float (&eixos)[3],
                float magnitude) {
    if (confirmada) {
      return;
    }
    for (uint8_t eixo = 0; eixo < 3; ++eixo) {
      if (milivolts[eixo] < configuracao::MINIMO_EIXO_ACELEROMETRO_MV ||
          milivolts[eixo] > configuracao::MAXIMO_EIXO_ACELEROMETRO_MV) {
        reiniciarJanela();
        return;
      }
    }

    if (amostras) {
      for (uint8_t eixo = 0; eixo < 3; ++eixo) {
        minimos[eixo] = fminf(minimos[eixo], eixos[eixo]);
        maximos[eixo] = fmaxf(maximos[eixo], eixos[eixo]);
        if (maximos[eixo] - minimos[eixo] >
            configuracao::VARIACAO_MAXIMA_TESTE_ACELEROMETRO_G) {
          reiniciarJanela();
          break;
        }
      }
    }
    if (!amostras) {
      for (uint8_t eixo = 0; eixo < 3; ++eixo) {
        minimos[eixo] = maximos[eixo] = eixos[eixo];
      }
    }

    somaMagnitude += magnitude;
    if (++amostras >= configuracao::AMOSTRAS_MINIMAS_TESTE_ACELEROMETRO) {
      const float media = somaMagnitude / amostras;
      confirmada = media >= configuracao::MAGNITUDE_MINIMA_TESTE_ACELEROMETRO_G &&
                   media <= configuracao::MAGNITUDE_MAXIMA_TESTE_ACELEROMETRO_G;
      reiniciarJanela();
    }
  }
};

/**
 * @brief Amostra os três eixos e executa a máquina de deteção de queda.
 * @param contexto Parâmetro de tarefa FreeRTOS; não é usado.
 * @return Não retorna; é terminada apenas pelo scheduler/destruição da tarefa.
 * @details Aguarda o período configurado, obtém os três canais ADC sob mutex partilhado,
 * converte milivolts em g e calcula a magnitude e a variação de movimento filtrada.
 * Avança pelas fases Normal, BaixaGravidade, Impacto, Imobilidade e Espera; se confirmar
 * imobilidade após a sequência de queda, publica a indicação pendente sob mutex. Também
 * atualiza magnitude, movimento, número de amostras e lacunas para os leitores.
 * @note Criada por acelerometro::iniciar() no núcleo 0.
 */
void tarefa(void*) {
  TickType_t proximoDespertar = xTaskGetTickCount();
  ValidacaoAcelerometro validacao;
  uint32_t sequenciaMl = 0;

  for (;;) {
    vTaskDelayUntil(&proximoDespertar, pdMS_TO_TICKS(configuracao::PERIODO_ACELEROMETRO_MS));
    if (!amostragemAtiva) {
      fase = Fase::Normal;
      temAmostraAnterior = false;
      intensidadeMovimento = 0;
      ultimaAmostra = 0;
      validacao.reiniciarJanela();
      while (!amostragemAtiva.load()) ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
      proximoDespertar = xTaskGetTickCount();
      continue;
    }
    uint32_t agora = millis();
    const uint32_t sequenciaAtual = ++sequenciaMl;
    uint16_t milivolts[3];

    if (xSemaphoreTake(mutexAdcSensores, pdMS_TO_TICKS(3)) != pdTRUE) {
      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      ++estado.lacunas;
      xSemaphoreGive(mutexEstado);
      fall_ml::invalidarJanela();
      continue;
    }

    const uint32_t instanteAquisicaoUs = micros();
    milivolts[0] = analogReadMilliVolts(configuracao::PINO_ACELEROMETRO_X);
    milivolts[1] = analogReadMilliVolts(configuracao::PINO_ACELEROMETRO_Y);
    milivolts[2] = analogReadMilliVolts(configuracao::PINO_ACELEROMETRO_Z);
    xSemaphoreGive(mutexAdcSensores);

    bool utilizavel = true;
    for (uint16_t mv : milivolts)
      utilizavel &= mv >= configuracao::MINIMO_EIXO_ACELEROMETRO_MV &&
                    mv <= configuracao::MAXIMO_EIXO_ACELEROMETRO_MV;
    if (!utilizavel) {
      fase = Fase::Normal;
      temAmostraAnterior = false;
      intensidadeMovimento = 0;
      ultimaAmostra = 0;
      validacao.reiniciarJanela();
      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      ++estado.lacunas;
      xSemaphoreGive(mutexEstado);
      fall_ml::invalidarJanela();
      continue;
    }

    if (ultimaAmostra && agora - ultimaAmostra > configuracao::PERIODO_ACELEROMETRO_MS * 3) {
      fase = Fase::Normal;
      validacao.reiniciarJanela();
      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      ++estado.lacunas;
      xSemaphoreGive(mutexEstado);
    }
    ultimaAmostra = agora;

    float eixos[3];
    for (int indice = 0; indice < 3; ++indice) {
      eixos[indice] = (milivolts[indice] - configuracao::ZERO_ACELEROMETRO_EIXO_MV[indice]) /
                 configuracao::SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[indice];
    }
    float magnitudeG =
        sqrtf(eixos[0] * eixos[0] + eixos[1] * eixos[1] + eixos[2] * eixos[2]);
    validacao.observar(milivolts, eixos, magnitudeG);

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
              inicioFase = agora;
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
          inicioFase = agora;
          inicioImobilidade = 0;
        } else if (agora - inicioFase > configuracao::JANELA_IMPACTO_MS) {
          fase = Fase::Normal;
        }
        break;

      case Fase::Imobilidade:
        // Este prazo nao reinicia quando o trabalhador continua a mover-se.
        if (agora - inicioFase >= configuracao::LIMITE_FASE_IMOBILIDADE_MS) {
          fase = Fase::Normal;
          inicioImobilidade = 0;
          break;
        }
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
    for (int indice = 0; indice < 3; ++indice) {
      estado.eixosMv[indice] = milivolts[indice];
      estado.eixosG[indice] = eixos[indice];
    }
    estado.magnitudeG = magnitudeG;
    estado.emMovimento = emMovimento;
    estado.validado = validacao.confirmada;
    estado.ultimaAmostraMs = agora;
    ++estado.amostras;
    xSemaphoreGive(mutexEstado);

    // O ML recebe a MESMA leitura, sem novo acesso ao ADC, sem clipping,
    // rotacao ou remocao de gravidade. Inferencia nunca corre nesta tarefa.
    {
      fall_ml::Amostra amostra;
      amostra.instanteUs = instanteAquisicaoUs;
      amostra.sequencia = sequenciaAtual;
      for (uint8_t eixo = 0; eixo < 3; ++eixo) amostra.eixosG[eixo] = eixos[eixo];
      fall_ml::submeter(amostra);
    }
  }
}

}  // namespace

namespace acelerometro {

/**
 * @brief Prepara o mutex/ADC e inicia a tarefa do ADXL335.
 * @param nenhum.
 * @return true se o mutex e a tarefa forem criados; false se falhar a criação do mutex
 * ou da tarefa.
 * @details Cria o mutex que protege a leitura publicada, configura a atenuação dos três
 * GPIO ADC e cria a tarefa de amostragem com a stack/prioridade de configuração.
 * @note Chamada por eventos::iniciar() durante o arranque.
 */
bool iniciar() {
  if (!mutexAdcSensores) return false;
  amostragemAtiva = true;
  mutexEstado = xSemaphoreCreateMutex();
  if (!mutexEstado) {
    return false;
  }

  analogSetPinAttenuation(configuracao::PINO_ACELEROMETRO_X, ADC_11db);
  analogSetPinAttenuation(configuracao::PINO_ACELEROMETRO_Y, ADC_11db);
  analogSetPinAttenuation(configuracao::PINO_ACELEROMETRO_Z, ADC_11db);

  if (!fall_ml::iniciar()) Serial.println("Fall ML unavailable; heuristic fall detector retained");

  if (xTaskCreatePinnedToCore(tarefa, "ADXL335", configuracao::PILHA_ACELEROMETRO_BYTES, nullptr,
                            configuracao::PRIORIDADE_ACELEROMETRO, &referenciaTarefa, 0) == pdPASS) return true;
  vSemaphoreDelete(mutexEstado); mutexEstado = nullptr;
  return false;
}

void definirAtivo(bool ativo) {
  fall_ml::definirAtivo(ativo);
  amostragemAtiva.store(ativo);
  if (ativo && referenciaTarefa) xTaskNotifyGive(referenciaTarefa);
}

/**
 * @brief Obtém uma cópia coerente da última leitura do acelerómetro.
 * @param nenhum.
 * @return Estrutura LeituraAcelerometro; se o mutex ainda não existir, devolve a
 * estrutura com valores iniciais.
 * @details Copia o estado enquanto mantém o mutex, para não observar campos atualizados
 * a meio da publicação pela tarefa de amostragem.
 * @note Usada por eventos::atualizar(), pelo diagnóstico e pelo algoritmo ECG.
 */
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

/**
 * @brief Consome a indicação de queda confirmada.
 * @param nenhum.
 * @return true uma única vez por queda confirmada; false se não houver queda pendente
 * ou se o mutex não estiver inicializado.
 * @details Lê e limpa a flag pendente e o campo público estado.queda dentro da mesma
 * secção crítica, impedindo que duas chamadas reportem a mesma queda.
 * @note Chamada pelo gestor eventos::atualizar().
 */
bool consumirQueda() {
  if (!mutexEstado) {
    return false;
  }

  xSemaphoreTake(mutexEstado, portMAX_DELAY);
  bool resultado = quedaPendente;
  quedaPendente = false;
  estado.queda = false;
  xSemaphoreGive(mutexEstado);
  return fall_ml::selecionarQueda(resultado);
}

uint32_t margemPilha() { return referenciaTarefa ? uxTaskGetStackHighWaterMark(referenciaTarefa) : 0; }

}  // namespace acelerometro
