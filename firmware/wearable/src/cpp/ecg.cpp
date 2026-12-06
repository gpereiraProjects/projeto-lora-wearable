#include "../headers/ecg.h"

#include "../headers/accelerometer.h"
#include "../headers/adc_lock.h"
#include "../headers/config.h"

#include <esp_timer.h>
#include <freertos/task.h>
#include <math.h>

namespace {

SemaphoreHandle_t mutexEstado = nullptr;
TaskHandle_t referenciaTarefa = nullptr;
esp_timer_handle_t referenciaTemporizador = nullptr;
LeituraEcg estado;
bool alteracaoPendente = false;
uint32_t somaBpmDesdeEnvio = 0;
uint32_t contagemBpmDesdeEnvio = 0;

/**
 * @brief Callback do temporizador que sinaliza uma amostra ECG à tarefa.
 * @param contexto Contexto passado pela API esp_timer; não é usado.
 * @return nenhum.
 * @details Envia uma notificação FreeRTOS para a tarefa guardada em referenciaTarefa;
 * não faz leitura ADC nem processa o sinal dentro do callback.
 * @note Registada em ecg::iniciar() como callback do temporizador periódico.
 */
void notificarAmostragem(void*) {
  xTaskNotifyGive(referenciaTarefa);
}

/**
 * @brief Executa a amostragem, validação e análise contínua do ECG.
 * @param contexto Parâmetro de tarefa FreeRTOS; não é usado.
 * @return Não retorna enquanto a tarefa existir.
 * @details Aguarda notificações do temporizador, mede o ADC sob mutex comum, conta
 * lacunas e avalia cada janela de um segundo quanto a taxa, saturação e amplitude.
 * Depois estabiliza a linha de base, filtra o sinal, deteta picos, calcula intervalos
 * RR/BPM e mantém uma média curta. Compara a média com a referência em períodos de
 * estabilidade e deteta alteração persistente ou irregularidade RR; publica flags e
 * medições dentro do mutex de estado. O período inicial serve para formar a referência.
 * @note Criada por ecg::iniciar() no núcleo 1; acelerómetro fornece a condição de repouso.
 */
void tarefa(void*) {
  uint32_t inicio = millis();
  bool arranqueConcluido = false;
  uint32_t ultimaAmostraUs = 0;
  uint32_t inicioJanela = millis();
  uint32_t sinalValidoDesde = 0;
  uint16_t minimoAdc = 4095;
  uint16_t maximoAdc = 0;
  uint16_t amostras = 0;
  uint16_t saturadas = 0;
  float linhaBase = 0;
  float filtrado = 0;
  float amplitude = 0;
  float referencia = 0;
  uint8_t historicoBpm[5] = {};
  uint8_t totalHistorico = 0;
  uint8_t indiceHistorico = 0;
  uint32_t ultimoPico = 0;
  uint32_t alteracaoDesde = 0;
  uint32_t rrIrregularDesde = 0;
  uint32_t ultimoAlarme = 0;
  bool armado = true;
  bool sinalValido = false;
  bool filtroPreparado = false;

  for (;;) {
    const uint32_t notificacoes = ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    if (notificacoes > 1) {
      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      estado.notificacoesPerdidas += notificacoes - 1;
      estado.lacunas += notificacoes - 1;
      xSemaphoreGive(mutexEstado);
    }
    uint32_t agoraUs = micros();
    uint32_t agora = millis();
    // Latch: o rollover de millis() nunca reabre a aprendizagem inicial.
    arranqueConcluido |= agora - inicio >= configuracao::INICIALIZACAO_ECG_MS;

    if (notificacoes > 1 || (ultimaAmostraUs && agoraUs - ultimaAmostraUs > configuracao::LACUNA_ECG_US)) {
      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      if (notificacoes <= 1) ++estado.lacunas;
      xSemaphoreGive(mutexEstado);

      sinalValido = false;
      filtroPreparado = false;
      totalHistorico = 0;
      ultimoPico = 0;
      sinalValidoDesde = 0;
      alteracaoDesde = rrIrregularDesde = 0;
    }
    ultimaAmostraUs = agoraUs;

    if (xSemaphoreTake(mutexAdcSensores, pdMS_TO_TICKS(2)) != pdTRUE) {
      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      ++estado.timeoutsAdc;
      ++estado.lacunas;
      estado.sinalValido = estado.bpmValido = false;
      estado.arranqueConcluido = arranqueConcluido;
      xSemaphoreGive(mutexEstado);
      sinalValido = filtroPreparado = false;
      totalHistorico = 0; ultimoPico = sinalValidoDesde = alteracaoDesde = rrIrregularDesde = 0;
      continue;
    }
    uint16_t leituraAdc = analogRead(configuracao::PINO_ECG);
    xSemaphoreGive(mutexAdcSensores);

    minimoAdc = min(minimoAdc, leituraAdc);
    maximoAdc = max(maximoAdc, leituraAdc);
    ++amostras;
    if (leituraAdc < configuracao::SATURACAO_INFERIOR_ECG ||
        leituraAdc > configuracao::SATURACAO_SUPERIOR_ECG) {
      ++saturadas;
    }

    if (agora - inicioJanela >= 1000) {
      bool aceitavel =
          amostras >= configuracao::AMOSTRAS_MINIMAS_ECG && saturadas <= 2 &&
          maximoAdc - minimoAdc >= configuracao::AMPLITUDE_MINIMA_ECG &&
          maximoAdc - minimoAdc <= configuracao::AMPLITUDE_MAXIMA_ECG;

      if (!aceitavel) {
        sinalValido = false;
        filtroPreparado = false;
        totalHistorico = 0;
        ultimoPico = 0;
        sinalValidoDesde = 0;
        alteracaoDesde = rrIrregularDesde = 0;
      } else {
        if (!sinalValidoDesde) {
          sinalValidoDesde = agora;
        }
        sinalValido = agora - sinalValidoDesde >= configuracao::SINAL_ESTAVEL_ECG_MS;
      }

      xSemaphoreTake(mutexEstado, portMAX_DELAY);
      estado.sinalValido = sinalValido;
      xSemaphoreGive(mutexEstado);

      inicioJanela = agora;
      minimoAdc = 4095;
      maximoAdc = 0;
      amostras = saturadas = 0;
    }

    if (sinalValido) {
      if (!filtroPreparado) {
        linhaBase = leituraAdc;
        filtrado = amplitude = 0;
        filtroPreparado = true;
        armado = true;
      } else {
        linhaBase += 0.005f * (leituraAdc - linhaBase);
        filtrado += 0.18f * ((leituraAdc - linhaBase) - filtrado);
        amplitude += 0.01f * (fabsf(filtrado) - amplitude);
        float limiar = fmaxf(18.0f, 2.0f * amplitude);

        if (filtrado < limiar * 0.4f) {
          armado = true;
        }

        if (armado && filtrado > limiar) {
          armado = false;

          if (ultimoPico) {
            uint32_t intervaloRr = agora - ultimoPico;
            if (intervaloRr >= 60000UL / configuracao::BPM_MAXIMO_ECG &&
                intervaloRr <= 60000UL / configuracao::BPM_MINIMO_ECG) {
              uint8_t bpm = 60000UL / intervaloRr;
              historicoBpm[indiceHistorico] = bpm;
              indiceHistorico = (indiceHistorico + 1) % 5;
              if (totalHistorico < 5) {
                ++totalHistorico;
              }

              float media = 0;
              for (uint8_t indice = 0; indice < totalHistorico; ++indice) {
                media += historicoBpm[indice];
              }
              media /= totalHistorico;

              LeituraAcelerometro movimento = acelerometro::obterLeitura();
              bool estavel = movimento.amostras > 0 &&
                            agora - movimento.ultimaAmostraMs <= 100 && !movimento.emMovimento;

              if (estavel && !arranqueConcluido) {
                referencia = referencia ? 0.8f * referencia + 0.2f * media : media;
              } else if (estavel && referencia == 0) {
                referencia = media;
              }

              bool alterado = estavel && referencia > 0 &&
                             fabsf(media - referencia) >= configuracao::ALTERACAO_BPM_ECG;
              if (alterado) {
                if (!alteracaoDesde) {
                  alteracaoDesde = agora;
                }
              } else {
                alteracaoDesde = 0;
                if (estavel && referencia > 0) {
                  referencia = 0.999f * referencia + 0.001f * media;
                }
              }

              bool irregular = estavel && totalHistorico == 5;
              if (irregular) {
                float mediaRr = 0;
                float variancia = 0;
                for (uint8_t indice = 0; indice < 5; ++indice) {
                  mediaRr += 60000.0f / historicoBpm[indice];
                }
                mediaRr /= 5;

                for (uint8_t indice = 0; indice < 5; ++indice) {
                  float delta = 60000.0f / historicoBpm[indice] - mediaRr;
                  variancia += delta * delta;
                }
                irregular = sqrtf(variancia / 5) / mediaRr >= configuracao::VARIACAO_RR_ECG;
              }

              if (irregular) {
                if (!rrIrregularDesde) {
                  rrIrregularDesde = agora;
                }
              } else {
                rrIrregularDesde = 0;
              }

              bool alerta =
                  arranqueConcluido &&
                  ((alteracaoDesde &&
                    agora - alteracaoDesde >=
                        configuracao::DURACAO_ALTERACAO_ECG_MS) ||
                   (rrIrregularDesde &&
                    agora - rrIrregularDesde >= configuracao::DURACAO_RR_IRREGULAR_MS));

              xSemaphoreTake(mutexEstado, portMAX_DELAY);
              estado.bpm = (uint8_t)lroundf(media);
              estado.bpmValido = true;
              estado.bpmReferencia = (uint8_t)lroundf(referencia);
              estado.arranqueConcluido = arranqueConcluido;
              somaBpmDesdeEnvio += estado.bpm;
              ++contagemBpmDesdeEnvio;

              if (alerta &&
                  (!ultimoAlarme ||
                   agora - ultimoAlarme >= configuracao::ESPERA_ALARME_ECG_MS)) {
                estado.alteracaoCardiaca = alteracaoPendente = true;
                ultimoAlarme = agora;
              }
              xSemaphoreGive(mutexEstado);
            }
          }
          ultimoPico = agora;
        }
      }
    }

    xSemaphoreTake(mutexEstado, portMAX_DELAY);
    ++estado.amostras;
    estado.ultimaAmostraMs = agora;
    if (!sinalValido || !ultimoPico || agora - ultimoPico > 2500) {
      estado.bpmValido = false;
    }
    estado.arranqueConcluido = arranqueConcluido;
    xSemaphoreGive(mutexEstado);
  }
}

}  // namespace

namespace ecg {

/**
 * @brief Inicializa o estado ECG, tarefa de amostragem e temporizador de 200 Hz.
 * @param nenhum.
 * @return true se mutex, tarefa, temporizador e arranque periódico forem bem-sucedidos;
 * false no primeiro recurso que falhar.
 * @details Cria o mutex de estado, configura a atenuação do GPIO ECG, inicia a tarefa
 * no núcleo configurado, cria o esp_timer com notificarAmostragem() e arranca o período
 * definido por PERIODO_ECG_US.
 * @note Chamada por eventos::iniciar(); em caso de falha parcial o chamador regista erro.
 */
bool iniciar() {
  if (!mutexAdcSensores) return false;
  mutexEstado = xSemaphoreCreateMutex();
  if (!mutexEstado) {
    return false;
  }

  analogSetPinAttenuation(configuracao::PINO_ECG, ADC_11db);
  if (xTaskCreatePinnedToCore(tarefa, "ECG", configuracao::PILHA_ECG_BYTES, nullptr,
                              configuracao::PRIORIDADE_ECG, &referenciaTarefa, 1) != pdPASS) {
    vSemaphoreDelete(mutexEstado); mutexEstado = nullptr;
    return false;
  }

  esp_timer_create_args_t argumentos = {};
  argumentos.callback = notificarAmostragem;
  argumentos.name = "ecg200";
  if (esp_timer_create(&argumentos, &referenciaTemporizador) == ESP_OK) {
    if (esp_timer_start_periodic(referenciaTemporizador, configuracao::PERIODO_ECG_US) == ESP_OK) return true;
    esp_timer_delete(referenciaTemporizador);
    referenciaTemporizador = nullptr;
  }
  vTaskDelete(referenciaTarefa); referenciaTarefa = nullptr;
  vSemaphoreDelete(mutexEstado); mutexEstado = nullptr;
  return false;
}

/**
 * @brief Obtém uma cópia coerente da última leitura ECG.
 * @param nenhum.
 * @return LeituraEcg; devolve valores iniciais se o mutex não tiver sido criado.
 * @details Copia todos os campos sob mutex para evitar leituras parciais enquanto a
 * tarefa publica BPM, validade, referência e contadores.
 * @note Usada pelo OLED, diagnóstico, gestor LoRaWAN e criação de eventos.
 */
LeituraEcg obterLeitura() {
  LeituraEcg resultado;
  if (!mutexEstado) {
    return resultado;
  }

  xSemaphoreTake(mutexEstado, portMAX_DELAY);
  resultado = estado;
  xSemaphoreGive(mutexEstado);
  return resultado;
}

/**
 * @brief Consome uma alteração cardíaca sinalizada pela análise ECG.
 * @param nenhum.
 * @return true se havia nova alteração; false se não havia ou o mutex não existe.
 * @details Lê e limpa alteracaoPendente e estado.alteracaoCardiaca dentro do mutex,
 * entregando cada ocorrência ao gestor de eventos uma única vez.
 * @note Chamada por eventos::atualizar().
 */
bool consumirAlteracaoCardiaca() {
  if (!mutexEstado) {
    return false;
  }

  xSemaphoreTake(mutexEstado, portMAX_DELAY);
  bool resultado = alteracaoPendente;
  alteracaoPendente = false;
  estado.alteracaoCardiaca = false;
  xSemaphoreGive(mutexEstado);
  return resultado;
}

/**
 * @brief Calcula a média inteira de BPM acumulada desde a última limpeza.
 * @param nenhum.
 * @return Média truncada para uint8_t; zero se não houver amostras ou mutex.
 * @details Divide somaBpmDesdeEnvio por contagemBpmDesdeEnvio enquanto detém o mutex,
 * sem alterar os acumuladores.
 * @note Consultada pela tarefa LoRaWAN ao preparar eventos que transportam BPM.
 */
uint8_t mediaBpm() {
  if (!mutexEstado) {
    return 0;
  }

  xSemaphoreTake(mutexEstado, portMAX_DELAY);
  uint8_t resultado =
      contagemBpmDesdeEnvio ? (uint8_t)(somaBpmDesdeEnvio / contagemBpmDesdeEnvio) : 0;
  xSemaphoreGive(mutexEstado);
  return resultado;
}

/**
 * @brief Reinicia os acumuladores da média BPM.
 * @param nenhum.
 * @return nenhum.
 * @details Sob mutex, zera soma e contagem; as amostras futuras passam a formar a média
 * do próximo intervalo de envio.
 * @note Chamada pela tarefa LoRaWAN depois de RadioLib aceitar localmente um uplink
 * elegível; isso não significa confirmação de receção pela aplicação TTN.
 */
void limparMediaBpm() {
  if (!mutexEstado) {
    return;
  }

  xSemaphoreTake(mutexEstado, portMAX_DELAY);
  somaBpmDesdeEnvio = contagemBpmDesdeEnvio = 0;
  xSemaphoreGive(mutexEstado);
}

uint32_t margemPilha() { return referenciaTarefa ? uxTaskGetStackHighWaterMark(referenciaTarefa) : 0; }

}  // namespace ecg
