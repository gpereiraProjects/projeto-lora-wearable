#include "src/headers/config.h"
#include "src/headers/types.h"
#include "src/headers/adc_lock.h"
#include "src/headers/events.h"
#include "src/headers/display.h"
#include "src/headers/ecg.h"
#include "src/headers/accelerometer.h"
#include "src/headers/gps.h"
#include "src/headers/lorawan.h"

#include <cstring>

// Inicializa a consola, o OLED, o acesso ao ADC e a máquina de estados.
void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  ecra::iniciar();

  if (!iniciarMutexAdc()) {
    Serial.println("Falha no mutex ADC");
  }

  eventos::iniciar();
  ecra::mostrar("Clique + 1,5 s", "para iniciar");
}

// Atualiza estados, ecrã e diagnóstico periódico sem bloquear os sensores.
void loop() {
  uint32_t agora = millis();
  eventos::atualizar(agora);

  static uint32_t ultimaAtualizacaoEcra = 0;
  static uint32_t ultimoDiagnostico = 0;
  static uint32_t amostrasEcgAnteriores = 0;
  static uint32_t amostrasAcelerometroAnteriores = 0;
  static uint32_t caracteresNmeaAnteriores = 0;

  if (agora - ultimaAtualizacaoEcra >= configuracao::PERIODO_ECRA_MS) {
    ultimaAtualizacaoEcra = agora;

    if (!strcmp(eventos::descricaoEstado(), "Aguardar botao")) {
      ecra::mostrar("Aguardar botao", "Clique + segure 1,5s");
    } else {
      LeituraEcg coracao = ecg::obterLeitura();
      LeituraAcelerometro aceleracao = acelerometro::obterLeitura();
      LeituraGps posicao = sensorGps::obterLeitura();
      char detalhes[64];

      snprintf(detalhes, sizeof(detalhes),
               "ECG:%s ACC:%s\nGPS:%s TTN:%s\nBPM:%u CAL:PEND",
               coracao.sinalValido ? "OK" : "--",
               aceleracao.amostras && agora - aceleracao.ultimaAmostraMs < 100 ? "OK" : "--",
               posicao.posicaoValida ? "FIX" : "--", lorawan::ligadoARede() ? "OK" : "--",
               coracao.bpmValido ? coracao.bpm : 0);
      ecra::mostrar(eventos::descricaoEstado(), detalhes);
    }
  }

  if (agora - ultimoDiagnostico >= configuracao::PERIODO_DIAGNOSTICO_MS) {
    uint32_t decorrido = ultimoDiagnostico
                            ? agora - ultimoDiagnostico
                            : configuracao::PERIODO_DIAGNOSTICO_MS;
    ultimoDiagnostico = agora;

    LeituraEcg coracao = ecg::obterLeitura();
    LeituraAcelerometro aceleracao = acelerometro::obterLeitura();
    LeituraGps posicao = sensorGps::obterLeitura();

    Serial.printf(
        "diag ecg_hz=%lu ecg_gaps=%lu bpm=%u acc_hz=%lu acc_gaps=%lu "
        "nmea_delta=%lu nmea_err=%lu gps_fix=%d join=%d err=%d\n",
        (unsigned long)((coracao.amostras - amostrasEcgAnteriores) * 1000UL / decorrido),
        (unsigned long)coracao.lacunas, coracao.bpmValido ? coracao.bpm : 0,
        (unsigned long)((aceleracao.amostras - amostrasAcelerometroAnteriores) *
                        1000UL / decorrido),
        (unsigned long)aceleracao.lacunas,
        (unsigned long)(posicao.caracteresNmea - caracteresNmeaAnteriores),
        (unsigned long)posicao.errosChecksum, posicao.posicaoValida ? 1 : 0,
        lorawan::ligadoARede() ? 1 : 0, lorawan::ultimoErro());

    amostrasEcgAnteriores = coracao.amostras;
    amostrasAcelerometroAnteriores = aceleracao.amostras;
    caracteresNmeaAnteriores = posicao.caracteresNmea;
  }

  delay(configuracao::PERIODO_CICLO_MS);
}
