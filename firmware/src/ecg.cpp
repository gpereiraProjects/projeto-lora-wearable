#include "ecg.h"
#include "config.h"
#include "adc_lock.h"
#include "accelerometer.h"
#include <esp_timer.h>
#include <freertos/task.h>
#include <math.h>
namespace {
SemaphoreHandle_t stateLock=nullptr;
TaskHandle_t taskHandle=nullptr;
esp_timer_handle_t timerHandle=nullptr;
EcgSnapshot state;
bool anomalyPending=false;
uint32_t bpmSumSinceSend=0, bpmCountSinceSend=0;
void tick(void*) { xTaskNotifyGive(taskHandle); }

void task(void*) {
  uint32_t started=millis(), lastSampleUs=0, windowAt=millis(), validSince=0;
  uint16_t minAdc=4095,maxAdc=0, samples=0, clipped=0;
  float baseline=0,filtered=0,amplitude=0,reference=0;
  uint8_t bpmRing[5]={},ringCount=0,ringAt=0;
  uint32_t lastPeak=0, changeSince=0,rrBadSince=0, lastAlarm=0;
  bool armed=true, signal=false, filterReady=false;
  for (;;) {
    ulTaskNotifyTake(pdTRUE,portMAX_DELAY);
    uint32_t nowUs=micros(),now=millis();
    if (lastSampleUs && nowUs-lastSampleUs>cfg::ECG_GAP_US) {
      xSemaphoreTake(stateLock,portMAX_DELAY); ++state.gaps; xSemaphoreGive(stateLock);
      signal=false; filterReady=false; ringCount=0; lastPeak=0; validSince=0;
      changeSince=rrBadSince=0;
    }
    lastSampleUs=nowUs;
    if (xSemaphoreTake(sensorAdcLock,pdMS_TO_TICKS(2))!=pdTRUE) continue;
    uint16_t adc=analogRead(cfg::ECG);
    xSemaphoreGive(sensorAdcLock);
    minAdc=min(minAdc,adc); maxAdc=max(maxAdc,adc); ++samples;
    if (adc<cfg::ECG_CLIP_LOW || adc>cfg::ECG_CLIP_HIGH) ++clipped;
    if (now-windowAt>=1000) {
      bool acceptable=samples>=cfg::ECG_QUALITY_MIN_SAMPLES && clipped<=2 &&
        maxAdc-minAdc>=cfg::ECG_QUALITY_MIN_SPAN && maxAdc-minAdc<=cfg::ECG_QUALITY_MAX_SPAN;
      if (!acceptable) {
        signal=false; filterReady=false; ringCount=0; lastPeak=0; validSince=0;
        changeSince=rrBadSince=0;
      }
      else { if (!validSince) validSince=now; signal=now-validSince>=cfg::ECG_SIGNAL_STABLE_MS; }
      xSemaphoreTake(stateLock,portMAX_DELAY); state.signal=signal; xSemaphoreGive(stateLock);
      windowAt=now; minAdc=4095; maxAdc=0; samples=clipped=0;
    }
    if (signal) {
      if (!filterReady) { baseline=adc; filtered=amplitude=0; filterReady=true; armed=true; }
      else {
        baseline+=0.005f*(adc-baseline);
        filtered+=0.18f*((adc-baseline)-filtered);
        amplitude+=0.01f*(fabsf(filtered)-amplitude);
        float threshold=fmaxf(18.0f,2.0f*amplitude);
        if (filtered<threshold*0.4f) armed=true;
        if (armed && filtered>threshold) {
          armed=false;
          if (lastPeak) {
            uint32_t rr=now-lastPeak;
            if (rr>=60000UL/cfg::ECG_MAX_BPM && rr<=60000UL/cfg::ECG_MIN_BPM) {
              uint8_t bpm=60000UL/rr;
              bpmRing[ringAt]=bpm; ringAt=(ringAt+1)%5; if (ringCount<5) ++ringCount;
              float mean=0; for (uint8_t i=0;i<ringCount;++i) mean+=bpmRing[i]; mean/=ringCount;
              AccSnapshot motion=accelerometer::snapshot();
              bool stable=motion.samples>0 && now-motion.lastSampleMs<=100 && !motion.active;
              if (stable && now-started<=cfg::ECG_STARTUP_MS)
                reference=reference?0.8f*reference+0.2f*mean:mean;
              else if (stable && reference==0) reference=mean;
              bool changed=stable && reference>0 && fabsf(mean-reference)>=cfg::ECG_BPM_SHIFT;
              if (changed) { if (!changeSince) changeSince=now; }
              else { changeSince=0; if (stable && reference>0) reference=0.999f*reference+0.001f*mean; }
              bool irregular=stable && ringCount==5;
              if (irregular) {
                float avgRr=0,variance=0;
                for (uint8_t i=0;i<5;++i) avgRr+=60000.0f/bpmRing[i];
                avgRr/=5;
                for (uint8_t i=0;i<5;++i) { float d=60000.0f/bpmRing[i]-avgRr; variance+=d*d; }
                irregular=sqrtf(variance/5)/avgRr>=cfg::ECG_RR_CV;
              }
              if (irregular) { if (!rrBadSince) rrBadSince=now; } else rrBadSince=0;
              bool alert=now-started>=cfg::ECG_STARTUP_MS &&
                ((changeSince && now-changeSince>=cfg::ECG_CHANGE_MS) ||
                 (rrBadSince && now-rrBadSince>=cfg::ECG_RR_IRREGULAR_MS));
              xSemaphoreTake(stateLock,portMAX_DELAY);
              state.bpm=(uint8_t)lroundf(mean); state.bpmValid=true;
              state.referenceBpm=(uint8_t)lroundf(reference); state.startupComplete=now-started>=cfg::ECG_STARTUP_MS;
              bpmSumSinceSend+=state.bpm; ++bpmCountSinceSend;
              if (alert && (!lastAlarm || now-lastAlarm>=cfg::ECG_ALARM_COOLDOWN_MS)) {
                state.anomaly=anomalyPending=true; lastAlarm=now;
              }
              xSemaphoreGive(stateLock);
            }
          }
          lastPeak=now;
        }
      }
    }
    xSemaphoreTake(stateLock,portMAX_DELAY);
    ++state.samples; state.lastSampleMs=now;
    if (!signal || !lastPeak || now-lastPeak>2500) state.bpmValid=false;
    state.startupComplete=now-started>=cfg::ECG_STARTUP_MS;
    xSemaphoreGive(stateLock);
  }
}
}
namespace ecg {
bool begin() {
  stateLock=xSemaphoreCreateMutex(); if (!stateLock) return false;
  analogSetPinAttenuation(cfg::ECG,ADC_11db);
  if (xTaskCreatePinnedToCore(task,"ECG",cfg::ECG_STACK_BYTES,nullptr,cfg::ECG_PRIORITY,&taskHandle,1)!=pdPASS) return false;
  esp_timer_create_args_t args={}; args.callback=tick; args.name="ecg200";
  if (esp_timer_create(&args,&timerHandle)!=ESP_OK) return false;
  return esp_timer_start_periodic(timerHandle,cfg::ECG_PERIOD_US)==ESP_OK;
}
EcgSnapshot snapshot() {
  EcgSnapshot result; if (!stateLock) return result;
  xSemaphoreTake(stateLock,portMAX_DELAY); result=state; xSemaphoreGive(stateLock); return result;
}
bool takeAnomaly() {
  if (!stateLock) return false;
  xSemaphoreTake(stateLock,portMAX_DELAY); bool result=anomalyPending;
  anomalyPending=false; state.anomaly=false; xSemaphoreGive(stateLock); return result;
}
uint8_t meanBpm() {
  if (!stateLock) return 0;
  xSemaphoreTake(stateLock,portMAX_DELAY);
  uint8_t result=bpmCountSinceSend ? (uint8_t)(bpmSumSinceSend/bpmCountSinceSend):0;
  xSemaphoreGive(stateLock); return result;
}
void clearMeanBpm() {
  if (!stateLock) return;
  xSemaphoreTake(stateLock,portMAX_DELAY);
  bpmSumSinceSend=bpmCountSinceSend=0;
  xSemaphoreGive(stateLock);
}
}
