#include "adc_lock.h"
SemaphoreHandle_t sensorAdcLock=nullptr;
bool beginAdcLock() { sensorAdcLock=xSemaphoreCreateMutex(); return sensorAdcLock!=nullptr; }
