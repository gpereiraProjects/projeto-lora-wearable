#pragma once

#include "types.h"
#include "config.h"

namespace sensorGps {

inline void atualizarFrescura(LeituraGps& leitura, uint32_t agora) {
  const uint32_t decorrido = agora - leitura.atualizadoMs;
  const bool recente = leitura.snapshotValido && decorrido <= configuracao::FRESCURA_SNAPSHOT_GPS_MS;
  leitura.posicaoValida = leitura.posicaoValida && recente &&
      agora - leitura.ultimoFixMs <= configuracao::IDADE_MAXIMA_GPS_MS;
  if (leitura.posicaoValida) leitura.idadeFixMs = agora - leitura.ultimoFixMs;
  leitura.horaValida &= recente;
  if (leitura.horaValida) leitura.instanteUtc += decorrido / 1000;
  leitura.satelitesValidos &= recente;
  leitura.hdopValido &= recente;
}

/**
 * @brief Configura UART2 e inicia tarefa de leitura do GPS.
 * @param nenhum.
 * @return true se o mutex e a tarefa foram criados; false em falha.
 * @details Recebe bytes da UART a 9600 baud e entrega-os ao descodificador TinyGPS++.
 * @note Chamado por eventos::iniciar(); a ligação de receção é TX do GPS para RX da ESP32.
 */
bool iniciar();

/**
 * @brief Copia a última posição, hora UTC e diagnóstico do GPS.
 * @param nenhum.
 * @return LeituraGps com flags de validade, dados e contadores NMEA.
 * @details A implementação devolve snapshot protegido por mutex; caracteres recebidos
 * não implicam que exista fix.
 * @note Usada por OLED/Serial e preparação de eventos LoRaWAN.
 */
LeituraGps obterLeitura();

/** Menor margem livre observada na stack, em bytes; zero se nao iniciada. */
uint32_t margemPilha();

}  // namespace sensorGps
