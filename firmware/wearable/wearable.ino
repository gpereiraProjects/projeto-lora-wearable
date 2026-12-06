#include "src/headers/config.h"
#include "src/headers/types.h"
#include "src/headers/adc_lock.h"
#include "src/headers/events.h"
#include "src/headers/display.h"
#include "src/headers/ecg.h"
#include "src/headers/accelerometer.h"
#include "src/headers/gps.h"
#include "src/headers/lorawan.h"
#include "src/headers/diagnostics.h"
#include <freertos/task.h>

/**
 * @brief Inicializa a consola, o OLED e os módulos do wearable.
 * @param nenhum.
 * @return nenhum; o resultado da criação de módulos é registado pelos próprios módulos.
 * @details Configura a consola USB a 115200 baud, a resolução ADC a 12 bits, inicia o
 * OLED e cria o mutex comum às leituras ADC. Depois chama eventos::iniciar(), que lança
 * as tarefas de sensores e LoRaWAN, e apresenta o ecrã inicial de calibração.
 * @note É executada uma vez pelo runtime Arduino após o arranque ou reset da ESP32.
 */
void setup() {
  vTaskPrioritySet(nullptr, configuracao::PRIORIDADE_SEGURANCA);
  Serial.begin(115200);
  analogReadResolution(12);
  ecra::iniciar();

  if (!iniciarMutexAdc()) {
    Serial.println("Falha no mutex ADC");
  }

  eventos::iniciar();
  diagnostico::iniciar();
  Serial.println("Envie RESET_NORMAL com fim de linha para repor uma emergencia por USB.");
}

/**
 * @brief Atualiza a máquina de estados e as interfaces não bloqueantes do wearable.
 * @param nenhum.
 * @return nenhum.
 * @details Em cada ciclo lê o comando de reposição USB, chama eventos::atualizar() e atualiza o OLED no período
 * configurado e imprime, a cada período de diagnóstico, as diferenças dos contadores
 * dos sensores, a validade ECG/GPS e o estado LoRaWAN. Guarda os contadores atuais para
 * calcular a taxa no ciclo seguinte e termina com um atraso curto configurado.
 * @note É chamada repetidamente pelo runtime Arduino; as amostragens rápidas decorrem
 * em tarefas FreeRTOS independentes.
 */
void loop() {
  eventos::lerComandoResetSerie();
  uint32_t agora = millis();
  eventos::atualizar(agora);

  static uint32_t ultimaAtualizacaoEcra = 0;
  static uint32_t ultimoDiagnostico = 0;
  static ecra::IndicadoresNormais indicadores;
  ecra::Snapshot snapshot;
  snapshot.ecran = eventos::obterEstadoEcran(agora);
  if (snapshot.ecran.tipo == eventos::Ecran::Inicializacao)
    snapshot.inicializacao = eventos::obterEstadoEcranInicializacao();
  if (!ultimaAtualizacaoEcra || agora - ultimaAtualizacaoEcra >= configuracao::PERIODO_ECRA_MS) {
    ultimaAtualizacaoEcra = agora;
    const auto coracao = ecg::obterLeitura();
    const auto aceleracao = acelerometro::obterLeitura();
    const auto posicao = sensorGps::obterLeitura();
    indicadores.bpm = coracao.bpmValido ? coracao.bpm : 0;
    indicadores.acelerometroOk = aceleracao.validado && aceleracao.amostras &&
        millis() - aceleracao.ultimaAmostraMs < 100;
    for (uint16_t mv : aceleracao.eixosMv)
      indicadores.acelerometroOk &= mv >= configuracao::MINIMO_EIXO_ACELEROMETRO_MV &&
                                  mv <= configuracao::MAXIMO_EIXO_ACELEROMETRO_MV;
    indicadores.gpsOk = posicao.posicaoValida;
    indicadores.loraOk = lorawan::comunicacaoConfirmada();
  }
  snapshot.indicadores = indicadores;
  ecra::publicar(snapshot);
  if (agora - ultimoDiagnostico >= configuracao::PERIODO_DIAGNOSTICO_MS) {
    ultimoDiagnostico = agora;
    diagnostico::publicar(eventos::totalDescartesLocais(), eventos::totalReposicoesRetidas());
  }
  delay(configuracao::PERIODO_CICLO_MS);
}
