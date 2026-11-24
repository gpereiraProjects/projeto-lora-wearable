#pragma once

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

extern SemaphoreHandle_t mutexAdcSensores;

/**
 * @brief Cria o mutex partilhado pelas tarefas que usam entradas ADC.
 * @param nenhum.
 * @return true quando criado; false quando FreeRTOS não conseguiu alocar o mutex.
 * @details Guarda o handle global mutexAdcSensores, que serializa leituras ECG e ADXL335.
 * @note Chamado por setup() antes de eventos::iniciar().
 */
bool iniciarMutexAdc();
