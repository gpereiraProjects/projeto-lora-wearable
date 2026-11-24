#include "../../wearable/src/headers/accelerometer.h"
#include "../../wearable/src/headers/adc_lock.h"
#include "../../wearable/src/headers/config.h"

namespace {

bool iniciado = false;
uint32_t ultimoRelatorio = 0;
uint32_t amostrasAnteriores = 0;

}  // namespace

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  iniciado = iniciarMutexAdc() && acelerometro::iniciar();
  if (!iniciado) {
    Serial.println("Falha ao iniciar ADC ou acelerometro.");
    return;
  }
  ultimoRelatorio = millis();
  Serial.println("ADXL335. Comece em repouso, depois mude a orientacao de cada eixo.");
  Serial.printf("Queda: menos de %.2f g por %lu ms, impacto de pelo menos %.2f g, "
                "depois %lu ms de imobilidade.\n",
                configuracao::LIMIAR_QUEDA_LIVRE_G,
                (unsigned long)configuracao::DURACAO_QUEDA_LIVRE_MS,
                configuracao::LIMIAR_IMPACTO_G,
                (unsigned long)configuracao::DURACAO_IMOBILIDADE_MS);
}

void loop() {
  delay(configuracao::PERIODO_CICLO_MS);
  if (!iniciado) {
    return;
  }

  if (acelerometro::consumirQueda()) {
    Serial.printf("QUEDA DETETADA aos %lu ms.\n", (unsigned long)millis());
  }

  const uint32_t agora = millis();
  const uint32_t decorrido = agora - ultimoRelatorio;
  if (decorrido >= 200) {
    const LeituraAcelerometro leitura = acelerometro::obterLeitura();
    const float hz = (leitura.amostras - amostrasAnteriores) * 1000.0f / decorrido;
    Serial.printf("X=%+.2f g (%u mV) Y=%+.2f g (%u mV) Z=%+.2f g (%u mV) | "
                  "norma=%.2f g | validado=%u movimento=%u | %.1f Hz lacunas=%lu\n",
                  leitura.eixosG[0], (unsigned)leitura.eixosMv[0],
                  leitura.eixosG[1], (unsigned)leitura.eixosMv[1],
                  leitura.eixosG[2], (unsigned)leitura.eixosMv[2], leitura.magnitudeG,
                  (unsigned)leitura.validado, (unsigned)leitura.emMovimento, hz,
                  (unsigned long)leitura.lacunas);
    amostrasAnteriores = leitura.amostras;
    ultimoRelatorio = agora;
  }
}
