#include "../../wearable/src/headers/accelerometer.h"
#include "../../wearable/src/headers/adc_lock.h"
#include "../../wearable/src/headers/config.h"
#include "../../wearable/src/headers/ecg.h"

namespace {

bool iniciado = false;
uint32_t ultimoRelatorio = 0;
uint32_t amostrasAnteriores = 0;

}  // namespace

namespace acelerometro {

LeituraAcelerometro obterLeitura() {
  // O ECG usa a imobilidade para criar a referência e avaliar alterações.
  LeituraAcelerometro leitura;
  leitura.amostras = 1;
  leitura.ultimaAmostraMs = millis() - configuracao::PERIODO_ACELEROMETRO_MS;
  return leitura;
}

}  // namespace acelerometro

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  iniciado = iniciarMutexAdc() && ecg::iniciar();
  if (!iniciado) {
    Serial.println("Falha ao iniciar ADC ou ECG.");
    return;
  }
  ultimoRelatorio = millis();
  Serial.printf("ECG no GPIO %d. Acelerometro simulado em repouso.\n", configuracao::PINO_ECG);
  Serial.printf("Taxa alvo: %lu Hz. A aguardar sinal valido.\n",
                (unsigned long)(1000000UL / configuracao::PERIODO_ECG_US));
}

void loop() {
  delay(20);
  if (!iniciado) {
    return;
  }

  if (ecg::consumirAlteracaoCardiaca()) {
    Serial.println("Evento: alteracao cardiaca detetada pelo algoritmo experimental.");
  }

  const uint32_t agora = millis();
  const uint32_t decorrido = agora - ultimoRelatorio;
  if (decorrido >= 1000) {
    const LeituraEcg leitura = ecg::obterLeitura();
    const float hz = (leitura.amostras - amostrasAnteriores) * 1000.0f / decorrido;
    Serial.printf("ECG sinal=%s | BPM=", leitura.sinalValido ? "valido" : "invalido");
    if (leitura.bpmValido) {
      Serial.print(leitura.bpm);
    } else {
      Serial.print("--");
    }
    Serial.printf(" | referencia=%u | arranque=%s | %.1f Hz | amostras=%lu lacunas=%lu\n",
                  (unsigned)leitura.bpmReferencia,
                  leitura.arranqueConcluido ? "concluido" : "em curso", hz,
                  (unsigned long)leitura.amostras, (unsigned long)leitura.lacunas);
    amostrasAnteriores = leitura.amostras;
    ultimoRelatorio = agora;
  }
}
