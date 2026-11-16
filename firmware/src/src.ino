#include "config.h"
#include "types.h"
#include "adc_lock.h"
#include "events.h"
#include "display.h"
#include "ecg.h"
#include "accelerometer.h"
#include "gps.h"
#include "lorawan.h"
#include <cstring>

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  screen::begin();
  if (!beginAdcLock()) Serial.println("Falha no mutex ADC");
  events::begin();
  screen::show("Clique + 1,5 s", "para iniciar");
}

void loop() {
  uint32_t now=millis();
  events::update(now);
  static uint32_t lastDisplay=0,lastLog=0;
  static uint32_t previousEcg=0,previousAcc=0,previousNmea=0;
  if (now-lastDisplay>=cfg::DISPLAY_PERIOD_MS) {
    lastDisplay=now;
    if (!strcmp(events::status(),"Aguardar botao")) {
      screen::show("Aguardar botao","Clique + segure 1,5s");
    } else {
    EcgSnapshot heart=ecg::snapshot();
    AccSnapshot acc=accelerometer::snapshot();
    GpsSnapshot pos=gpsSensor::snapshot();
    char detail[64];
    snprintf(detail,sizeof(detail),"ECG:%s ACC:%s\nGPS:%s TTN:%s\nBPM:%u CAL:PEND",
             heart.signal?"OK":"--",acc.samples && now-acc.lastSampleMs<100?"OK":"--",
             pos.fix?"FIX":"--",lorawan::joined()?"OK":"--",
             heart.bpmValid?heart.bpm:0);
    screen::show(events::status(),detail);
    }
  }
  if (now-lastLog>=cfg::DIAG_PERIOD_MS) {
    uint32_t elapsed=lastLog?now-lastLog:cfg::DIAG_PERIOD_MS;
    lastLog=now;
    EcgSnapshot heart=ecg::snapshot();
    AccSnapshot acc=accelerometer::snapshot();
    GpsSnapshot pos=gpsSensor::snapshot();
    Serial.printf("diag ecg_hz=%lu ecg_gaps=%lu bpm=%u acc_hz=%lu acc_gaps=%lu nmea_delta=%lu nmea_err=%lu gps_fix=%d join=%d err=%d\n",
      (unsigned long)((heart.samples-previousEcg)*1000UL/elapsed),
      (unsigned long)heart.gaps,heart.bpmValid?heart.bpm:0,
      (unsigned long)((acc.samples-previousAcc)*1000UL/elapsed),
      (unsigned long)acc.gaps,(unsigned long)(pos.chars-previousNmea),
      (unsigned long)pos.checksums,
      pos.fix?1:0,lorawan::joined()?1:0,lorawan::lastError());
    previousEcg=heart.samples; previousAcc=acc.samples; previousNmea=pos.chars;
  }
  delay(cfg::MAIN_POLL_MS);
}
