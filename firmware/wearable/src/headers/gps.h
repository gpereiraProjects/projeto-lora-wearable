#pragma once

#include "types.h"

namespace sensorGps {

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

}  // namespace sensorGps
