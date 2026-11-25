#include "../../wearable/src/headers/config.h"
#include "../../wearable/src/headers/gps.h"

namespace {

bool iniciado = false;
uint32_t caracteresAnteriores = 0;

}  // namespace

void setup() {
  Serial.begin(115200);
  iniciado = sensorGps::iniciar();
  if (!iniciado) {
    Serial.println("Falha ao iniciar a tarefa GPS.");
    return;
  }
  Serial.printf("GPS UART2 RX=%d TX=%d a %lu baud. A aguardar dados NMEA.\n",
                configuracao::PINO_GPS_RX, configuracao::PINO_GPS_TX,
                (unsigned long)configuracao::VELOCIDADE_GPS_BAUD);
}

void loop() {
  delay(1000);
  if (!iniciado) {
    return;
  }

  const LeituraGps leitura = sensorGps::obterLeitura();
  const bool novosDados = leitura.caracteresNmea != caracteresAnteriores;
  caracteresAnteriores = leitura.caracteresNmea;
  if (leitura.posicaoValida) {
    Serial.printf("Posicao valida: lat=%.6f lon=%.6f idade=%lu ms",
                  leitura.latitudeE6 / 1000000.0, leitura.longitudeE6 / 1000000.0,
                  (unsigned long)leitura.idadeFixMs);
  } else {
    Serial.print(novosDados ? "Dados NMEA sem posicao valida" : "Sem novos dados NMEA");
  }

  if (leitura.satelitesValidos) {
    Serial.printf(" | satelites=%u", (unsigned)leitura.satelites);
  }
  if (leitura.hdopValido) {
    Serial.printf(" | HDOP=%.1f", leitura.hdop);
  }
  Serial.printf(" | nmea_chars=%lu nmea_ok=%lu nmea_bad=%lu nmea_fix=%lu\n",
                (unsigned long)leitura.caracteresNmea, (unsigned long)leitura.checksumsPassados,
                (unsigned long)leitura.errosChecksum, (unsigned long)leitura.frasesComFix);
}
