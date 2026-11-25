#include "../../wearable/src/headers/config.h"
#include "../../wearable/src/headers/display.h"

namespace {

const ecra::IndicadoresNormais estadoNormal{72, true, true, true};

void mostrarSequencia() {
  Serial.println("Logo (3 s)");
  ecra::mostrarLogo(255);
  delay(3000);

  Serial.println("A inicializar (10 s)");
  uint32_t inicio = millis();
  uint32_t quadroAnterior = UINT32_MAX;
  for (uint32_t agora = millis(); agora - inicio < 10000; agora = millis()) {
    const uint32_t quadro = (agora - inicio) / configuracao::PERIODO_ANIMACAO_INICIAL_MS;
    if (quadro != quadroAnterior) {
      ecra::mostrarInicializacao(quadro % 8);
      quadroAnterior = quadro;
    }
    delay(configuracao::PERIODO_CICLO_MS);
  }

  const char* const sensores[] = {"Acelerometro", "ECG", "GPS", "Comunicacao"};
  const char* const resultados[] = {"OK", "PENDENTE"};
  for (const char* sensor : sensores) {
    for (const char* resultado : resultados) {
      Serial.printf("%s %s (2 s)\n", sensor, resultado);
      ecra::mostrarResultadoInicializacao(sensor, resultado);
      delay(2000);
    }
  }

  Serial.println("Funcionamento normal (10 s, dados simulados)");
  const ecra::IndicadoresNormais estadosNormais[] = {
      estadoNormal,
      {96, false, true, true},
      {},
  };
  inicio = millis();
  bool entrou = true;
  for (uint32_t agora = millis(); agora - inicio < 10000; agora = millis()) {
    const uint32_t decorrido = agora - inicio;
    const size_t indice = decorrido < 4000 ? 0 : (decorrido < 7000 ? 1 : 2);
    ecra::mostrarNormal(estadosNormais[indice], agora, entrou);
    entrou = false;
    delay(configuracao::PERIODO_CICLO_MS);
  }

  const Causa causas[] = {Causa::Queda, Causa::Cardiaca, Causa::Ambas};
  for (Causa causa : causas) {
    Serial.printf("Suspeita simulada (causa %u, 7 s)\n", (unsigned)causa);
    inicio = millis();
    for (uint32_t segundos = 7; segundos > 0; --segundos) {
      ecra::mostrarSuspeita(causa, segundos);
      const uint32_t proximoQuadro = (8 - segundos) * 1000;
      while (millis() - inicio < proximoQuadro) {
        delay(configuracao::PERIODO_CICLO_MS);
      }
    }
  }

  Serial.println("A cancelar... (2 s)");
  ecra::mostrarSuspeita(Causa::Ambas, 0);
  delay(2000);

  Serial.println("Protocolo de Emergencia Ativo (5 s)");
  ecra::mostrarEstadoEmergencia(true);
  delay(5000);

  Serial.println("Protocolo de Emergencia Cancelado (5 s)");
  ecra::mostrarEstadoEmergencia(false);
  delay(5000);

  ecra::mostrarNormal(estadoNormal, millis(), true);
  Serial.println("Sequencia concluida. Envie 'r' para repetir.");
}

}  // namespace

void setup() {
  Serial.begin(115200);
  ecra::iniciar();
  mostrarSequencia();
}

void loop() {
  if (Serial.read() == 'r') {
    mostrarSequencia();
  } else {
    ecra::mostrarNormal(estadoNormal, millis(), false);
  }
  delay(configuracao::PERIODO_CICLO_MS);
}
