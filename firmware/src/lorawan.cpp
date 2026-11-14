#include "lorawan.h"
#include "config.h"
#include "payload.h"
#include "ecg.h"
#include "gps.h"
#include <SPI.h>
#include <RadioLib.h>
#include <Preferences.h>
#include <freertos/queue.h>
#include <freertos/task.h>
#include "credentials.h"
namespace {
SX1276 radio=new Module(cfg::LORA_CS,cfg::LORA_DIO0,cfg::LORA_RESET,cfg::LORA_DIO1);
const LoRaWANBand_t region=EU868;
LoRaWANNode node(&radio,&region,0);
QueueHandle_t emergency=nullptr,cancellation=nullptr,heartbeat=nullptr;
volatile bool isJoined=false;
volatile int16_t errorCode=0;
volatile uint32_t transmissions=0;
Preferences prefs;
bool restoreNonces() {
  if (!prefs.begin("lorawan",false)) return false;
  if (!prefs.isKey("nonces")) { prefs.end(); return true; }
  uint8_t data[RADIOLIB_LORAWAN_NONCES_BUF_SIZE];
  size_t n=prefs.getBytes("nonces",data,sizeof(data)); prefs.end();
  return n==sizeof(data) && node.setBufferNonces(data)==RADIOLIB_ERR_NONE;
}
bool saveNonces() {
  uint8_t data[RADIOLIB_LORAWAN_NONCES_BUF_SIZE];
  memcpy(data,node.getBufferNonces(),sizeof(data));
  if (!prefs.begin("lorawan",false)) return false;
  size_t n=prefs.putBytes("nonces",data,sizeof(data)); prefs.end();
  return n==sizeof(data);
}
bool pop(Event& e) {
  return xQueueReceive(emergency,&e,0)==pdTRUE ||
         xQueueReceive(cancellation,&e,0)==pdTRUE ||
         xQueueReceive(heartbeat,&e,0)==pdTRUE;
}
void task(void*) {
  SPI.begin(cfg::LORA_SCK,cfg::LORA_MISO,cfg::LORA_MOSI,cfg::LORA_CS);
  errorCode=radio.begin(868.0);
  if (errorCode!=RADIOLIB_ERR_NONE) { Serial.printf("Radio init: %d\n",errorCode); vTaskDelete(nullptr); }
  errorCode=node.beginOTAA(TTN_JOIN_EUI,TTN_DEV_EUI,nullptr,TTN_APP_KEY);
  if (errorCode!=RADIOLIB_ERR_NONE || !restoreNonces()) {
    Serial.println("OTAA/NVS init failed; join stopped to protect DevNonce");
    vTaskDelete(nullptr);
  }
  uint32_t nextJoin=0,lastRetry=0;
  uint8_t joinFailures=0;
  bool attempted=false;
  Event pending,deferred; bool hasPending=false,hasDeferred=false;
  for (;;) {
    uint32_t now=millis();
    if (!isJoined) {
      if (!attempted || (int32_t)(now-nextJoin)>=0) {
        attempted=true;
        int16_t result=node.activateOTAA();
        if (!saveNonces()) { errorCode=-32000; Serial.println("DevNonce NVS write failed"); vTaskDelete(nullptr); }
        if (result==RADIOLIB_LORAWAN_NEW_SESSION || result==RADIOLIB_LORAWAN_SESSION_RESTORED) {
          isJoined=true; errorCode=0; Serial.println("OTAA joined");
        } else {
          errorCode=result; Serial.printf("OTAA failed: %d\n",result);
          uint32_t wait=cfg::JOIN_RETRY_MS << min(joinFailures,(uint8_t)5);
          nextJoin=millis()+min(wait,cfg::JOIN_RETRY_MAX_MS);
          if (joinFailures<5) ++joinFailures;
        }
      }
    } else {
      if (!hasPending && hasDeferred) {
        pending=deferred; hasPending=true; hasDeferred=false;
      }
      if (!hasPending) hasPending=pop(pending);
      // Uma emergencia nova ultrapassa um cancelamento/heartbeat em retry.
      if (hasPending && !hasDeferred && pending.type!=EventType::AutomaticAlarm && pending.type!=EventType::ManualSos) {
        Event urgent;
        if (xQueueReceive(emergency,&urgent,0)==pdTRUE ||
            (pending.type==EventType::Heartbeat && xQueueReceive(cancellation,&urgent,0)==pdTRUE)) {
          deferred=pending; hasDeferred=true; pending=urgent; lastRetry=0;
        }
      }
      if (hasPending && (!lastRetry || now-lastRetry>=cfg::NETWORK_RETRY_MS)) {
        if (pending.type==EventType::Heartbeat) {
          pending.occurredMs=millis();
          pending.gps=gpsSensor::snapshot();
          pending.epoch=pending.gps.timeValid?pending.gps.epoch:0;
        }
        if (pending.type!=EventType::Cancelled) {
          EcgSnapshot heart=ecg::snapshot();
          pending.bpm=ecg::meanBpm();
          pending.bpmValid=pending.bpm!=0 && heart.signal;
          pending.referenceBpm=heart.referenceBpm;
        }
        uint8_t bytes[payload::LENGTH]; payload::encode(pending,bytes);
        int16_t result=node.sendReceive(bytes,sizeof(bytes),cfg::FPORT,false);
        if (result>=RADIOLIB_ERR_NONE) {
          if (pending.type!=EventType::Cancelled) ecg::clearMeanBpm();
          ++transmissions; hasPending=false; lastRetry=0; errorCode=0;
          Serial.printf("Uplink type=%u id=%lu\n",(unsigned)pending.type,(unsigned long)pending.id);
        } else {
          errorCode=result; lastRetry=millis();
          Serial.printf("Uplink failed: %d\n",result);
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}
}
namespace lorawan {
bool begin() {
  emergency=xQueueCreate(8,sizeof(Event)); cancellation=xQueueCreate(8,sizeof(Event));
  heartbeat=xQueueCreate(1,sizeof(Event));
  if (!emergency || !cancellation || !heartbeat) return false;
  return xTaskCreatePinnedToCore(task,"LoRaWAN",cfg::NETWORK_STACK_BYTES,nullptr,cfg::NETWORK_PRIORITY,nullptr,0)==pdPASS;
}
bool enqueue(const Event& event) {
  if (!emergency || !cancellation || !heartbeat) return false;
  if (event.type==EventType::Heartbeat) return xQueueOverwrite(heartbeat,&event)==pdPASS;
  QueueHandle_t q=event.type==EventType::Cancelled?cancellation:emergency;
  return xQueueSend(q,&event,0)==pdPASS;
}
bool joined() { return isJoined; }
int16_t lastError() { return errorCode; }
uint32_t sentCount() { return transmissions; }
}
