#include "../headers/adc_lock.h"

SemaphoreHandle_t mutexAdcSensores = nullptr;

/**
 * @brief Cria o mutex global de arbitragem das entradas ADC.
 * @param nenhum.
 * @return true se o mutex FreeRTOS foi criado; false se a criação falhou.
 * @details Guarda o handle em mutexAdcSensores, partilhado pelo leitor ECG e pelo
 * acelerómetro, para que as duas tarefas não iniciem leituras ADC simultâneas.
 * @note Invocada pelo setup() antes de iniciar as tarefas dos sensores.
 */
bool iniciarMutexAdc() {
  mutexAdcSensores = xSemaphoreCreateMutex();
  return mutexAdcSensores != nullptr;
}
