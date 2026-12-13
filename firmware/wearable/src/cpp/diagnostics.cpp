#include "../headers/diagnostics.h"
#include "../headers/config.h"
#include "../headers/ecg.h"
#include "../headers/accelerometer.h"
#include "../headers/gps.h"
#include "../headers/lorawan.h"
#include "../headers/display.h"
#include "../headers/fall_classifier.h"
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
  uint32_t fixAnterior = 0;
  // Reutilizar os mesmos 768 B para as tres linhas (<512 B cada, mesmo nos
  // extremos dos tipos). Nao reservar tres buffers na stack de 4096 B.
  char linha[768];
  Snapshot s;
  for (;;) {
#if GUARDIAN_FALL_ML_TRACE && GUARDIAN_FALL_ML_MODE != 0
    // A mailbox ML e drenada nesta tarefa, sem manter a trava durante Serial.
    fall_ml::TraceJanela trace;
    if (fall_ml::consumirTrace(trace)) {
      const auto& r = trace.resultado;
      snprintf(linha, sizeof(linha),
        "ML_TRACE seq=%lu valid=%d score=%.6f peak_g=%.4f peak_idx=%u consec=%u pos=%d "
        "cos_st=%.4f pre_n=%.4f post_n=%.4f ff=%.0f imp_w=%.0f imp_e=%.4f post_std=%.4f events=%lu",
        (unsigned long)r.sequencia, trace.valido ? 1 : 0, (double)r.probabilidade, (double)r.picoG,
        (unsigned)r.indicePico, (unsigned)r.consecutivas, r.positivo ? 1 : 0,
        (double)r.cossenoEstatico, (double)r.normaInicial, (double)r.normaFinal,
        (double)r.quedaLivre, (double)r.larguraImpacto, (double)r.energiaImpacto,
        (double)r.desvioAposPico, (unsigned long)trace.eventos);
      Serial.println(linha);
    }
    if (xQueueReceive(fila, &s, pdMS_TO_TICKS(100)) != pdTRUE) continue;
#else
    xQueueReceive(fila, &s, portMAX_DELAY);
#endif
    const uint32_t agora = millis();
    const uint32_t periodo = max(uint32_t(1), agora - anterior);
    const auto e = ecg::obterLeitura();
    const auto a = acelerometro::obterLeitura();
    const auto g = sensorGps::obterLeitura();
    const auto q = lorawan::obterEstatisticasFilas();
    const uint32_t idadeSnapshot = g.snapshotValido ? agora - g.atualizadoMs : UINT32_MAX;
    const uint32_t idadeFix = g.posicaoValida ? g.idadeFixMs : UINT32_MAX;
    snprintf(linha, sizeof(linha),
      "diag ecg_hz=%lu ecg_gaps=%lu ecg_adc_timeout=%lu ecg_notify_lost=%lu bpm=%u "
      "acc_hz=%lu acc_gaps=%lu nmea_chars=%lu nmea_ok=%lu nmea_bad=%lu "
      "gps_fix=%d gps_snapshot_age=%lld gps_age_ms=%lld join=%d err=%d hb_ms=%lu",
      (unsigned long)((uint64_t)(e.amostras - ecgAnterior) * 1000 / periodo),
      (unsigned long)e.lacunas, (unsigned long)e.timeoutsAdc, (unsigned long)e.notificacoesPerdidas,
      e.bpmValido ? e.bpm : 0,
      (unsigned long)((uint64_t)(a.amostras - accAnterior) * 1000 / periodo), (unsigned long)a.lacunas,
      (unsigned long)g.caracteresNmea, (unsigned long)g.checksumsPassados, (unsigned long)g.errosChecksum,
      g.posicaoValida ? 1 : 0, idadeSnapshot == UINT32_MAX ? -1LL : (long long)idadeSnapshot,
      idadeFix == UINT32_MAX ? -1LL : (long long)idadeFix, lorawan::ligadoARede() ? 1 : 0,
      lorawan::ultimoErro(), (unsigned long)configuracao::PERIODO_SINAL_MS);
    Serial.println(linha);
#if GUARDIAN_FALL_ML_TRACE
    snprintf(linha, sizeof(linha), "ACC_TRACE ax=%.4f ay=%.4f az=%.4f age_ms=%lu samples=%lu",
      (double)a.eixosG[0], (double)a.eixosG[1], (double)a.eixosG[2],
      (unsigned long)(agora - a.ultimaAmostraMs), (unsigned long)a.amostras);
    Serial.println(linha);
#endif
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
    snprintf(linha, sizeof(linha),
      "gps nmea_fix=%lu sats=%u sats_valid=%d hdop=%.1f lat_e6=%ld lon_e6=%ld",
      (unsigned long)(g.frasesComFix - fixAnterior), (unsigned)g.satelites,
      g.satelitesValidos ? 1 : 0, (double)g.hdop,
      (long)g.latitudeE6, (long)g.longitudeE6);
    Serial.println(linha);
    fixAnterior = g.frasesComFix;
#if GUARDIAN_FALL_ML_MODE != 0
    const auto ml = fall_ml::obterDiagnostico();
    snprintf(linha, sizeof(linha),
      "ml mode=%u ready=%d active=%d valid=%d calibrated=%d score=%.6f peak_g=%.3f "
      "window=%u eval=%lu positive=%lu dropped=%lu resets=%lu infer_us=%lu max_us=%lu stack_free_min_bytes=%lu",
      (unsigned)GUARDIAN_FALL_ML_MODE, ml.iniciado ? 1 : 0, ml.ativo ? 1 : 0, ml.valido ? 1 : 0,
      configuracao::CALIBRACAO_ADXL335_MEDIDA ? 1 : 0, (double)ml.probabilidade, (double)ml.picoG,
      (unsigned)ml.amostrasJanela, (unsigned long)ml.avaliacoes, (unsigned long)ml.positivos,
      (unsigned long)ml.descartesFila, (unsigned long)ml.reiniciosJanela,
      (unsigned long)ml.tempoUltimoUs, (unsigned long)ml.tempoMaximoUs, (unsigned long)fall_ml::margemPilha());
    Serial.println(linha);
#endif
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
