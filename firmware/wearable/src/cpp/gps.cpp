#include "../headers/gps.h"

#include "../headers/config.h"

#include <TinyGPS++.h>
#include <algorithm>
#include <freertos/task.h>
#include <freertos/semphr.h>

namespace {

HardwareSerial portaSerie(2);
TinyGPSPlus analisadorNmea;
SemaphoreHandle_t mutexGps = nullptr;
TaskHandle_t referenciaTarefa = nullptr;
LeituraGps estado;

/**
 * @brief Converte uma data de calendário gregoriano em dias desde 1970-01-01.
 * @param ano Ano completo, por exemplo 2026.
 * @param mes Mês de 1 a 12.
 * @param dia Dia do mês, válido para o mês/ano fornecidos.
 * @return Número de dias desde a época Unix, com suporte à aritmética de anos bissextos.
 * @details Usa a decomposição por eras de 400 anos do calendário gregoriano; não consulta
 * fuso horário, pois os componentes fornecidos pelo GPS representam UTC.
 * @note Função privada usada por tarefa() para compor instanteUtc.
 */
int32_t diasDesdeEpoca(int ano, unsigned mes, unsigned dia) {
  ano -= mes <= 2;
  int era = (ano >= 0 ? ano : ano - 399) / 400;
  unsigned anoDaEra = (unsigned)(ano - era * 400);
  unsigned diaDoAno = (unsigned)((153 * ((int)mes + (mes > 2 ? -3 : 9)) + 2) / 5 +
                            (int)dia - 1);
  unsigned diaDaEra = anoDaEra * 365 + anoDaEra / 4 - anoDaEra / 100 + diaDoAno;
  return era * 146097 + (int)diaDaEra - 719468;
}

/**
 * @brief Lê continuamente a UART do GPS e publica o snapshot descodificado.
 * @param contexto Parâmetro da tarefa FreeRTOS; não é usado.
 * @return Não retorna enquanto a tarefa estiver ativa.
 * @details Drena os bytes disponíveis para TinyGPS++, avalia validade e idade de posição,
 * satélites, HDOP, data/hora e coordenadas. Converte latitude/longitude para graus vezes
 * 10^6 e data/hora para segundos UTC. Copia contadores NMEA (caracteres, checksums e
 * frases com fix) para um snapshot por frase/lote. Bloqueia no driver UART sem bytes;
 * a copia protegida por mutex nao inclui parsing nem esperas de perifericos.
 * @note Criada por sensorGps::iniciar() no núcleo 1; o número de caracteres não garante
 * por si só um fix válido.
 */
void tarefa(void*) {
  uint32_t caracteresPublicados = 0;
  for (;;) {
    uint8_t bloco[128];
    // HardwareSerial::readBytes usa uart_read_bytes (bloqueante no driver, sem busy-wait).
    if (portaSerie.readBytes(bloco, 1) != 1) { vTaskDelay(pdMS_TO_TICKS(20)); continue; }
    size_t tamanho = 1;
    const size_t disponiveis = (size_t)portaSerie.available();
    if (disponiveis) tamanho += portaSerie.read(bloco + 1, std::min(disponiveis, sizeof(bloco) - 1));
    bool fraseNova = false;
    for (size_t i = 0; i < tamanho; ++i) fraseNova |= analisadorNmea.encode(bloco[i]);
    // Parsing por byte; conversao/publicacao apenas por frase ou lote de diagnostico.
    if (!fraseNova && analisadorNmea.charsProcessed() - caracteresPublicados < 128) continue;
    caracteresPublicados = analisadorNmea.charsProcessed();

    uint32_t agora = millis();
    LeituraGps seguinte;
    seguinte.snapshotValido = true;
    seguinte.atualizadoMs = agora;
    uint32_t idadeLocalizacao = analisadorNmea.location.age();
    seguinte.posicaoValida = analisadorNmea.location.isValid() &&
                             idadeLocalizacao <= configuracao::IDADE_MAXIMA_GPS_MS;

    if (seguinte.posicaoValida) {
      seguinte.latitudeE6 = (int32_t)lround(analisadorNmea.location.lat() * 1000000.0);
      seguinte.longitudeE6 = (int32_t)lround(analisadorNmea.location.lng() * 1000000.0);
      seguinte.idadeFixMs = idadeLocalizacao;
      seguinte.ultimoFixMs = agora - idadeLocalizacao;
    }

    seguinte.satelitesValidos = analisadorNmea.satellites.isValid() &&
                               analisadorNmea.satellites.age() <= configuracao::IDADE_MAXIMA_GPS_MS;
    if (seguinte.satelitesValidos) {
      seguinte.satelites = (uint8_t)std::min((uint32_t)analisadorNmea.satellites.value(), uint32_t(255));
    }

    seguinte.hdopValido = analisadorNmea.hdop.isValid() &&
                          analisadorNmea.hdop.age() <= configuracao::IDADE_MAXIMA_GPS_MS;
    if (seguinte.hdopValido) {
      seguinte.hdop = (float)analisadorNmea.hdop.hdop();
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
    seguinte.checksumsPassados = analisadorNmea.passedChecksum();
    seguinte.errosChecksum = analisadorNmea.failedChecksum();
    seguinte.frasesComFix = analisadorNmea.sentencesWithFix();

    xSemaphoreTake(mutexGps, portMAX_DELAY);
    estado = seguinte;
    xSemaphoreGive(mutexGps);

  }
}

}  // namespace

namespace sensorGps {

/**
 * @brief Configura UART2 para NMEA e inicia a tarefa leitora do GPS.
 * @param nenhum.
 * @return true se mutex e tarefa FreeRTOS forem criados; false se algum recurso falhar.
 * @details Cria o mutex do snapshot, define tamanho do buffer RX, inicia UART2 com baud
 * e pinos da configuração em formato SERIAL_8N1 e cria tarefa() com stack/prioridade
 * configuradas no núcleo 1.
 * @note Chamada durante eventos::iniciar(); ligação principal de receção é TX do GPS ao
 * GPIO configurado como RX.
 */
bool iniciar() {
  mutexGps = xSemaphoreCreateMutex();
  if (!mutexGps) {
    return false;
  }

  if (portaSerie.setRxBufferSize(configuracao::TAMANHO_BUFFER_GPS) < configuracao::TAMANHO_BUFFER_GPS) {
    vSemaphoreDelete(mutexGps); mutexGps = nullptr;
    return false;
  }
  portaSerie.setTimeout(portMAX_DELAY);
  portaSerie.begin(configuracao::VELOCIDADE_GPS_BAUD, SERIAL_8N1,
                  configuracao::PINO_GPS_RX, configuracao::PINO_GPS_TX);
  if (!portaSerie) {
    vSemaphoreDelete(mutexGps); mutexGps = nullptr;
    return false;
  }

  if (xTaskCreatePinnedToCore(tarefa, "GPS", configuracao::PILHA_GPS_BYTES, nullptr,
                            configuracao::PRIORIDADE_GPS, &referenciaTarefa, 1) == pdPASS) return true;
  portaSerie.end();
  vSemaphoreDelete(mutexGps); mutexGps = nullptr;
  return false;
}

/**
 * @brief Obtém uma cópia coerente dos últimos dados GPS publicados.
 * @param nenhum.
 * @return LeituraGps com posição, hora, validade e contadores; campos iniciais se ainda
 * não foi criado o mutex.
 * @details Copia o snapshot dentro do mutex partilhado com a tarefa UART, evitando ler
 * uma mistura de valores de duas iterações.
 * @note Usada por OLED, diagnóstico, eventos e preparação de uplinks LoRaWAN.
 */
LeituraGps obterLeitura() {
  LeituraGps resultado;
  if (!mutexGps) {
    return resultado;
  }

  xSemaphoreTake(mutexGps, portMAX_DELAY);
  resultado = estado;
  xSemaphoreGive(mutexGps);
  atualizarFrescura(resultado, millis());
  return resultado;
}

uint32_t margemPilha() { return referenciaTarefa ? uxTaskGetStackHighWaterMark(referenciaTarefa) : 0; }

}  // namespace sensorGps
