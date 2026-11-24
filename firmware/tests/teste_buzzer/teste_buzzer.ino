#include "../../wearable/src/headers/buzzer.h"
#include "../../wearable/src/headers/config.h"

namespace {

enum class Ensaio { Silencio, Suspeita, Alarme } ensaio = Ensaio::Silencio;
uint32_t inicio = 0;

}  // namespace

void setup() {
  Serial.begin(115200);
  avisador::iniciar();
  Serial.printf("Buzzer no GPIO %d.\n", configuracao::PINO_AVISADOR);
  Serial.println("Envie 'v' para aviso de suspeita, 'a' para alarme e 's' para silenciar.");
}

void loop() {
  const uint32_t agora = millis();
  switch (Serial.read()) {
    case 'v':
      inicio = agora;
      ensaio = Ensaio::Suspeita;
      avisador::avisarSuspeita(agora);
      Serial.printf("Aviso: %lu ms ligado / %lu ms desligado.\n",
                    (unsigned long)configuracao::AVISO_LIGADO_MS,
                    (unsigned long)configuracao::AVISO_DESLIGADO_MS);
      break;
    case 'a':
      inicio = agora;
      ensaio = Ensaio::Alarme;
      avisador::avisarEmergencia(agora);
      Serial.printf("Alarme: SOS ...---..., depois %lu ms ligado / %lu ms desligado.\n",
                    (unsigned long)configuracao::ALARME_LIGADO_MS,
                    (unsigned long)configuracao::ALARME_DESLIGADO_MS);
      break;
    case 's':
      avisador::silenciar();
      ensaio = Ensaio::Silencio;
      Serial.println("Silencio pedido pelo Monitor Serie.");
      break;
  }

  avisador::atualizar(agora);
  if (ensaio == Ensaio::Suspeita && agora - inicio >= configuracao::JANELA_CANCELAMENTO_MS) {
    avisador::silenciar();
    ensaio = Ensaio::Silencio;
    Serial.println("Fim da janela de suspeita simulada.");
  } else if (ensaio == Ensaio::Alarme && agora - inicio >= configuracao::LIMITE_AVISADOR_MS) {
    ensaio = Ensaio::Silencio;
    Serial.printf("Prazo do alarme atingido (%lu ms). O buzzer deve ficar em silencio.\n",
                  (unsigned long)configuracao::LIMITE_AVISADOR_MS);
  }

  delay(configuracao::PERIODO_CICLO_MS);
}
