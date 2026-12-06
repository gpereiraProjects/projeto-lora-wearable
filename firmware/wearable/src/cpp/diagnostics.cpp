#include "../headers/diagnostics.h"
#include "../headers/config.h"
#include "../headers/ecg.h"
#include "../headers/accelerometer.h"
#include "../headers/gps.h"
#include "../headers/lorawan.h"
#include "../headers/display.h"
#include <esp_system.h>
#include <esp_heap_caps.h>
#include <freertos/queue.h>
#include <freertos/task.h>
#include <cstdio>

namespace {
struct Snapshot { uint32_t descartes, reposicoes, pilhaSeguranca; };
StaticQueue_t controle;
uint8_t memoria[sizeof(Snapshot)];
QueueHandle_t fila = nullptr;
TaskHandle_t referenciaTarefa = nullptr;

void tarefa(void*) {
  uint32_t anterior = millis(), ecgAnterior = 0, accAnterior = 0;
  char linha[768];
  Snapshot s;
  for (;;) {
    xQueueReceive(fila, &s, portMAX_DELAY);
    const uint32_t agora = millis();
    const uint32_t periodo = max(uint32_t(1), agora - anterior);
    const auto e = ecg::obterLeitura();
    const auto a = acelerometro::obterLeitura();
    const auto g = sensorGps::obterLeitura();
    const auto q = lorawan::obterEstatisticasFilas();
    snprintf(linha, sizeof(linha),
      "diag ecg_hz=%lu ecg_gaps=%lu ecg_adc_timeout=%lu ecg_notify_lost=%lu bpm=%u "
      "acc_hz=%lu acc_gaps=%lu nmea_chars=%lu nmea_ok=%lu nmea_bad=%lu "
      "gps_fix=%d gps_snapshot_age=%lu gps_age_ms=%lu join=%d err=%d hb_ms=%lu",
      (unsigned long)((uint64_t)(e.amostras - ecgAnterior) * 1000 / periodo),
      (unsigned long)e.lacunas, (unsigned long)e.timeoutsAdc, (unsigned long)e.notificacoesPerdidas,
      e.bpmValido ? e.bpm : 0,
      (unsigned long)((uint64_t)(a.amostras - accAnterior) * 1000 / periodo), (unsigned long)a.lacunas,
      (unsigned long)g.caracteresNmea, (unsigned long)g.checksumsPassados, (unsigned long)g.errosChecksum,
      g.posicaoValida ? 1 : 0, (unsigned long)(g.snapshotValido ? agora - g.atualizadoMs : UINT32_MAX),
      (unsigned long)(g.posicaoValida ? g.idadeFixMs : UINT32_MAX), lorawan::ligadoARede() ? 1 : 0,
      lorawan::ultimoErro(), (unsigned long)configuracao::PERIODO_SINAL_MS);
    Serial.println(linha);
    snprintf(linha, sizeof(linha),
      "mem stack_free_min_bytes loop=%lu ecg=%lu acc=%lu gps=%lu radio=%lu oled=%lu diag=%lu "
      "heap_min=%lu heap_largest=%lu queue_reject=%lu/%lu/%lu hb_replace=%lu "
      "local_discard=%lu reset_deferred=%lu i2c_error=%lu",
      (unsigned long)s.pilhaSeguranca, (unsigned long)ecg::margemPilha(),
      (unsigned long)acelerometro::margemPilha(), (unsigned long)sensorGps::margemPilha(),
      (unsigned long)lorawan::margemPilha(), (unsigned long)ecra::margemPilha(),
      (unsigned long)uxTaskGetStackHighWaterMark(nullptr),
      (unsigned long)esp_get_minimum_free_heap_size(),
      (unsigned long)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT),
      (unsigned long)q.recusasEmergencia, (unsigned long)q.recusasConfirmacao,
      (unsigned long)q.recusasCancelamento, (unsigned long)q.heartbeatsSubstituidos,
      (unsigned long)s.descartes, (unsigned long)s.reposicoes, (unsigned long)ecra::totalFalhasI2c());
    Serial.println(linha);
    anterior = agora; ecgAnterior = e.amostras; accAnterior = a.amostras;
  }
}
}

namespace diagnostico {
void iniciar() {
  fila = xQueueCreateStatic(1, sizeof(Snapshot), memoria, &controle);
  if (xTaskCreatePinnedToCore(tarefa, "Diagnostico", configuracao::PILHA_DIAGNOSTICO_BYTES,
      nullptr, configuracao::PRIORIDADE_DIAGNOSTICO, &referenciaTarefa, 0) != pdPASS) {
    fila = nullptr; referenciaTarefa = nullptr;
    Serial.println("Diagnostic task unavailable; safety monitoring continues");
  }
}
void publicar(uint32_t descartes, uint32_t reposicoesRetidas) {
  const Snapshot s{descartes, reposicoesRetidas, uxTaskGetStackHighWaterMark(nullptr)};
  if (fila) xQueueOverwrite(fila, &s);
}
}
