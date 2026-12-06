#pragma once
#include "FreeRTOS.h"
using SemaphoreHandle_t = void*;
inline bool timeoutAdcTeste = false;
inline SemaphoreHandle_t xSemaphoreCreateMutex() { return (void*)1; }
inline int xSemaphoreTake(SemaphoreHandle_t mutex, uint32_t espera) { assert(mutex); return espera != portMAX_DELAY && timeoutAdcTeste ? pdFALSE : pdTRUE; }
inline void xSemaphoreGive(SemaphoreHandle_t mutex) { assert(mutex); }

inline unsigned mutexEliminadosTeste = 0;

inline void vSemaphoreDelete(SemaphoreHandle_t) { ++mutexEliminadosTeste; }
