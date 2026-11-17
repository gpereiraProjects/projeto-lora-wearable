#pragma once

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

extern SemaphoreHandle_t mutexAdcSensores;

// Inicializa a exclusão mútua usada pelo ECG e pelo acelerómetro.
bool iniciarMutexAdc();
