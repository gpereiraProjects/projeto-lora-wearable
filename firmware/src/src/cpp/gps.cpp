#include "../headers/gps.h"

#include "../headers/config.h"

#include <TinyGPS++.h>
#include <freertos/task.h>

namespace {

HardwareSerial portaSerie(2);
TinyGPSPlus analisadorNmea;
SemaphoreHandle_t mutexGps = nullptr;
LeituraGps estado;

// Converte uma data civil UTC em dias desde 1970-01-01.
int32_t diasDesdeEpoca(int ano, unsigned mes, unsigned dia) {
  ano -= mes <= 2;
  int era = (ano >= 0 ? ano : ano - 399) / 400;
  unsigned anoDaEra = (unsigned)(ano - era * 400);
  unsigned diaDoAno = (unsigned)((153 * ((int)mes + (mes > 2 ? -3 : 9)) + 2) / 5 +
                            (int)dia - 1);
  unsigned diaDaEra = anoDaEra * 365 + anoDaEra / 4 - anoDaEra / 100 + diaDoAno;
  return era * 146097 + (int)diaDaEra - 719468;
}

// Lê a UART, descodifica NMEA e publica posição e hora recentes.
void tarefa(void*) {
  for (;;) {
    while (portaSerie.available()) {
      analisadorNmea.encode(portaSerie.read());
    }

    uint32_t agora = millis();
    LeituraGps seguinte;
    seguinte.posicaoValida = analisadorNmea.location.isValid() &&
               analisadorNmea.location.age() <= configuracao::IDADE_MAXIMA_GPS_MS;

    if (seguinte.posicaoValida) {
      seguinte.latitudeE6 = (int32_t)lround(analisadorNmea.location.lat() * 1000000.0);
      seguinte.longitudeE6 = (int32_t)lround(analisadorNmea.location.lng() * 1000000.0);
      seguinte.ultimoFixMs = agora - analisadorNmea.location.age();
    }

    seguinte.horaValida =
        analisadorNmea.date.isValid() && analisadorNmea.time.isValid() &&
        analisadorNmea.date.age() <= configuracao::IDADE_MAXIMA_GPS_MS &&
        analisadorNmea.time.age() <= configuracao::IDADE_MAXIMA_GPS_MS &&
        analisadorNmea.date.year() >= 2020 && analisadorNmea.date.year() <= 2099;

    if (seguinte.horaValida) {
      int32_t dias = diasDesdeEpoca(analisadorNmea.date.year(), analisadorNmea.date.month(),
                                   analisadorNmea.date.day());
      seguinte.instanteUtc =
          (uint32_t)((uint64_t)dias * 86400ULL +
                     analisadorNmea.time.hour() * 3600ULL +
                     analisadorNmea.time.minute() * 60ULL + analisadorNmea.time.second() +
                     analisadorNmea.time.age() / 1000ULL);
    }

    seguinte.caracteresNmea = analisadorNmea.charsProcessed();
    seguinte.errosChecksum = analisadorNmea.failedChecksum();

    xSemaphoreTake(mutexGps, portMAX_DELAY);
    estado = seguinte;
    xSemaphoreGive(mutexGps);
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

}  // namespace

namespace sensorGps {

// Configura a UART2 e inicia a tarefa de leitura NMEA no núcleo 1.
bool iniciar() {
  mutexGps = xSemaphoreCreateMutex();
  if (!mutexGps) {
    return false;
  }

  portaSerie.setRxBufferSize(configuracao::TAMANHO_BUFFER_GPS);
  portaSerie.begin(configuracao::VELOCIDADE_GPS_BAUD, SERIAL_8N1,
                  configuracao::PINO_GPS_RX, configuracao::PINO_GPS_TX);

  return xTaskCreatePinnedToCore(tarefa, "GPS", configuracao::PILHA_GPS_BYTES, nullptr,
                                 configuracao::PRIORIDADE_GPS, nullptr, 1) == pdPASS;
}

// Copia o último estado GPS protegido pelo mutex da tarefa.
LeituraGps obterLeitura() {
  LeituraGps resultado;
  if (!mutexGps) {
    return resultado;
  }

  xSemaphoreTake(mutexGps, portMAX_DELAY);
  resultado = estado;
  xSemaphoreGive(mutexGps);
  return resultado;
}

}  // namespace sensorGps
