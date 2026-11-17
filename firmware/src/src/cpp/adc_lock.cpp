#include "../headers/adc_lock.h"

SemaphoreHandle_t mutexAdcSensores = nullptr;

// Cria o mutex partilhado pelas tarefas que leem entradas ADC.
bool iniciarMutexAdc() {
  mutexAdcSensores = xSemaphoreCreateMutex();
  return mutexAdcSensores != nullptr;
}
