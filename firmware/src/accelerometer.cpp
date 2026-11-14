#include "accelerometer.h"
#include "config.h"
#include "adc_lock.h"
#include <math.h>
#include <freertos/task.h>
namespace {
SemaphoreHandle_t stateLock=nullptr;
AccSnapshot state;
bool fallPending=false;
enum class Phase { Normal, LowG, Impact, Still, Cooldown } phase=Phase::Normal;
uint32_t phaseAt=0, lowStarted=0, lastSample=0, stillStarted=0;
float stillMean=0, stillAxis[3]={}, previousAxis[3]={}, motionEnergy=0;
bool havePrevious=false;

void task(void*) {
  TickType_t wake=xTaskGetTickCount();
  for (;;) {
    vTaskDelayUntil(&wake,pdMS_TO_TICKS(cfg::ACC_PERIOD_MS));
    uint32_t now=millis();
    uint16_t mv[3];
    if (xSemaphoreTake(sensorAdcLock,pdMS_TO_TICKS(3))!=pdTRUE) {
      xSemaphoreTake(stateLock,portMAX_DELAY); ++state.gaps; xSemaphoreGive(stateLock); continue;
    }
    mv[0]=analogReadMilliVolts(cfg::ACC_X);
    mv[1]=analogReadMilliVolts(cfg::ACC_Y);
    mv[2]=analogReadMilliVolts(cfg::ACC_Z);
    xSemaphoreGive(sensorAdcLock);
    if (lastSample && now-lastSample>cfg::ACC_PERIOD_MS*3) {
      phase=Phase::Normal;
      xSemaphoreTake(stateLock,portMAX_DELAY); ++state.gaps; xSemaphoreGive(stateLock);
    }
    lastSample=now;
    float axis[3];
    for (int i=0;i<3;++i) axis[i]=(mv[i]-cfg::ACC_ZERO_MV)/cfg::ACC_MV_PER_G;
    float magnitude=sqrtf(axis[0]*axis[0]+axis[1]*axis[1]+axis[2]*axis[2]);
    if (havePrevious) {
      float changeSq=0;
      for (int i=0;i<3;++i) { float d=axis[i]-previousAxis[i]; changeSq+=d*d; }
      motionEnergy=0.9f*motionEnergy+0.1f*sqrtf(changeSq);
    }
    for (int i=0;i<3;++i) previousAxis[i]=axis[i];
    havePrevious=true;
    bool active=motionEnergy>cfg::ACTIVITY_THRESHOLD_G;
    switch (phase) {
      case Phase::Normal:
        if (magnitude<cfg::FREEFALL_G) { phase=Phase::LowG; lowStarted=now; }
        break;
      case Phase::LowG:
        if (magnitude>=cfg::FREEFALL_G) {
          if (now-lowStarted>=cfg::FREEFALL_MS) {
            if (magnitude>=cfg::IMPACT_G) { phase=Phase::Still; stillStarted=0; }
            else { phase=Phase::Impact; phaseAt=now; }
          }
          else phase=Phase::Normal;
        }
        break;
      case Phase::Impact:
        if (magnitude>=cfg::IMPACT_G) { phase=Phase::Still; stillStarted=0; }
        else if (now-phaseAt>cfg::IMPACT_WINDOW_MS) phase=Phase::Normal;
        break;
      case Phase::Still:
        if (!stillStarted) {
          stillStarted=now; stillMean=magnitude;
          for (int i=0;i<3;++i) stillAxis[i]=axis[i];
        }
        // Comparar cada eixo, pois movimento pode manter a norma perto de 1 g.
        if (fabsf(magnitude-1.0f)>0.2f || fabsf(magnitude-stillMean)>cfg::STILL_DELTA_G ||
            fabsf(axis[0]-stillAxis[0])>cfg::STILL_DELTA_G ||
            fabsf(axis[1]-stillAxis[1])>cfg::STILL_DELTA_G ||
            fabsf(axis[2]-stillAxis[2])>cfg::STILL_DELTA_G) {
          stillStarted=now; stillMean=magnitude;
          for (int i=0;i<3;++i) stillAxis[i]=axis[i];
        } else {
          stillMean=0.98f*stillMean+0.02f*magnitude;
          for (int i=0;i<3;++i) stillAxis[i]=0.98f*stillAxis[i]+0.02f*axis[i];
        }
        if (now-stillStarted>=cfg::STILL_MS) {
          xSemaphoreTake(stateLock,portMAX_DELAY); fallPending=true; state.fall=true; xSemaphoreGive(stateLock);
          phase=Phase::Cooldown; phaseAt=now;
        }
        break;
      case Phase::Cooldown:
        if (now-phaseAt>=cfg::FALL_COOLDOWN_MS) phase=Phase::Normal;
        break;
    }
    xSemaphoreTake(stateLock,portMAX_DELAY);
    state.magnitude=magnitude; state.active=active; state.lastSampleMs=now; ++state.samples;
    xSemaphoreGive(stateLock);
  }
}
}
namespace accelerometer {
bool begin() {
  stateLock=xSemaphoreCreateMutex(); if (!stateLock) return false;
  analogSetPinAttenuation(cfg::ACC_X,ADC_11db);
  analogSetPinAttenuation(cfg::ACC_Y,ADC_11db);
  analogSetPinAttenuation(cfg::ACC_Z,ADC_11db);
  return xTaskCreatePinnedToCore(task,"ADXL335",cfg::ACC_STACK_BYTES,nullptr,cfg::ACC_PRIORITY,nullptr,0)==pdPASS;
}
AccSnapshot snapshot() {
  AccSnapshot result;
  if (!stateLock) return result;
  xSemaphoreTake(stateLock,portMAX_DELAY); result=state; xSemaphoreGive(stateLock);
  return result;
}
bool takeFall() {
  if (!stateLock) return false;
  xSemaphoreTake(stateLock,portMAX_DELAY);
  bool result=fallPending; fallPending=false; state.fall=false;
  xSemaphoreGive(stateLock); return result;
}
}
