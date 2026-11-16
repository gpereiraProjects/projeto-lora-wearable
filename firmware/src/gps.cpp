#include "gps.h"
#include "config.h"
#include <TinyGPS++.h>
#include <freertos/task.h>
namespace {
HardwareSerial port(2);
TinyGPSPlus parser;
SemaphoreHandle_t lock=nullptr;
GpsSnapshot state;
// UTC civil date -> Unix day count; evita depender do fuso horario do ESP32.
int32_t daysFromCivil(int y,unsigned m,unsigned d) {
  y-=m<=2;
  int era=(y>=0?y:y-399)/400;
  unsigned yoe=(unsigned)(y-era*400);
  unsigned doy=(unsigned)((153*((int)m+(m>2?-3:9))+2)/5+(int)d-1);
  unsigned doe=yoe*365+yoe/4-yoe/100+doy;
  return era*146097+(int)doe-719468;
}
void task(void*) {
  for (;;) {
    while (port.available()) parser.encode(port.read());
    uint32_t now=millis();
    GpsSnapshot next;
    next.fix=parser.location.isValid() && parser.location.age()<=cfg::GPS_MAX_AGE_MS;
    if (next.fix) {
      next.latE6=(int32_t)lround(parser.location.lat()*1000000.0);
      next.lonE6=(int32_t)lround(parser.location.lng()*1000000.0);
      next.lastFixMs=now-parser.location.age();
    }
    next.timeValid=parser.date.isValid() && parser.time.isValid() &&
      parser.date.age()<=cfg::GPS_MAX_AGE_MS && parser.time.age()<=cfg::GPS_MAX_AGE_MS &&
      parser.date.year()>=2020 && parser.date.year()<=2099;
    if (next.timeValid) {
      int32_t days=daysFromCivil(parser.date.year(),parser.date.month(),parser.date.day());
      next.epoch=(uint32_t)((uint64_t)days*86400ULL+parser.time.hour()*3600ULL+
                            parser.time.minute()*60ULL+parser.time.second()+parser.time.age()/1000ULL);
    }
    next.chars=parser.charsProcessed(); next.checksums=parser.failedChecksum();
    xSemaphoreTake(lock,portMAX_DELAY); state=next; xSemaphoreGive(lock);
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}
}
namespace gpsSensor {
bool begin() {
  lock=xSemaphoreCreateMutex(); if (!lock) return false;
  port.setRxBufferSize(cfg::GPS_RX_BUFFER);
  port.begin(cfg::GPS_BAUD,SERIAL_8N1,cfg::GPS_RX,cfg::GPS_TX);
  return xTaskCreatePinnedToCore(task,"GPS",cfg::GPS_STACK_BYTES,nullptr,cfg::GPS_PRIORITY,nullptr,1)==pdPASS;
}
GpsSnapshot snapshot() {
  GpsSnapshot result; if (!lock) return result;
  xSemaphoreTake(lock,portMAX_DELAY); result=state; xSemaphoreGive(lock); return result;
}
}
