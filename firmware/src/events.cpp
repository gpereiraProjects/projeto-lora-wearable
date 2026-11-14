#include "events.h"
#include "config.h"
#include "types.h"
#include "button.h"
#include "buzzer.h"
#include "accelerometer.h"
#include "ecg.h"
#include "gps.h"
#include "lorawan.h"
#include "adc_lock.h"
#include <Preferences.h>
#include <esp_system.h>
namespace {
enum class Mode { Waiting, Initializing, Normal, Suspected, Alarm } mode=Mode::Waiting;
uint32_t armedAt=0,lastHeartbeat=0,suspectedAt=0,activeId=0;
Cause cause=Cause::None;
Event unsent; bool hasUnsent=false;

uint32_t nextId() {
  Preferences p;
  if (p.begin("guardian",false)) {
    uint32_t previous=p.getUInt("event",0);
    uint32_t next=previous+1; if (!next) next=1;
    bool saved=p.putUInt("event",next)==sizeof(next);
    p.end();
    if (saved) return next;
  }
  Serial.println("Event ID NVS failed; random fallback");
  uint32_t fallback=esp_random(); return fallback?fallback:1;
}
Event make(EventType type,Cause reason,uint32_t id,uint32_t now) {
  Event e; e.type=type; e.cause=reason; e.id=id; e.occurredMs=now;
  e.gps=gpsSensor::snapshot(); e.epoch=e.gps.timeValid?e.gps.epoch:0;
  return e;
}
void submit(const Event& e) {
  if (!lorawan::enqueue(e)) {
    if (hasUnsent && e.type==EventType::Heartbeat) return;
    unsent=e; hasUnsent=true;
    Serial.println("Event queue full; retrying locally");
  }
}
void startAlarm(EventType type,uint32_t id,uint32_t now) {
  mode=Mode::Alarm; buzzer::alarm(now);
  submit(make(type,cause,id,now));
  Serial.printf("Alarm type=%u id=%lu\n",(unsigned)type,(unsigned long)id);
}
}
namespace events {
void begin() { button::begin(); buzzer::begin(); }
const char* status() {
  switch (mode) {
    case Mode::Waiting: return "Aguardar botao";
    case Mode::Initializing: return "A verificar";
    case Mode::Normal: return "Monitorizacao ativa";
    case Mode::Suspected: return "Suspeita: cancelar?";
    case Mode::Alarm: return "EMERGENCIA";
  }
  return "Estado desconhecido";
}
void update(uint32_t now) {
  button::update(now); buzzer::update(now);
  if (hasUnsent && lorawan::enqueue(unsent)) hasUnsent=false;
  if (mode==Mode::Waiting) {
    if (!button::takeArm()) return;
    if (!sensorAdcLock) { Serial.println("ADC mutex indisponivel; ativacao recusada"); return; }
    button::setArmed(true); armedAt=lastHeartbeat=now;
    bool accOk=accelerometer::begin();
    bool ecgOk=ecg::begin();
    bool gpsOk=gpsSensor::begin();
    bool netOk=lorawan::begin();
    if (!accOk || !ecgOk || !gpsOk || !netOk)
      Serial.printf("Falha tarefa ACC=%d ECG=%d GPS=%d TTN=%d\n",accOk,ecgOk,gpsOk,netOk);
    mode=Mode::Initializing;
    Serial.println("Ativado; diagnostico de sensores 10 s");
    return;
  }
  bool sos=button::takeSos();
  if (sos && (mode==Mode::Normal || mode==Mode::Initializing)) {
    activeId=nextId(); cause=Cause::None;
    startAlarm(EventType::ManualSos,activeId,now);
  }
  bool fall=accelerometer::takeFall(),heart=ecg::takeAnomaly();
  if (mode==Mode::Initializing && now-armedAt>=cfg::ECG_STARTUP_MS) mode=Mode::Normal;
  if (mode==Mode::Normal && (fall || heart)) {
    cause=(fall && heart)?Cause::Both:fall?Cause::Fall:Cause::Cardiac;
    activeId=nextId(); suspectedAt=now; mode=Mode::Suspected;
    buzzer::warning(now);
    Serial.printf("Suspeita id=%lu causa=%u\n",(unsigned long)activeId,(unsigned)cause);
  }
  if (mode==Mode::Suspected) {
    cause=(Cause)((uint8_t)cause | (fall?1:0) | (heart?2:0));
    uint32_t deadline=suspectedAt+cfg::CANCEL_WINDOW_MS;
    bool started=button::cancelStartedWithin(suspectedAt,deadline);
    if (started && button::cancelCompleted(now)) {
      buzzer::stop();
      Event e=make(EventType::Cancelled,cause,activeId,now);
      e.cancelElapsedSeconds=min((uint32_t)255,(now-suspectedAt+500)/1000);
      submit(e); mode=Mode::Normal;
      Serial.printf("Suspeita cancelada id=%lu\n",(unsigned long)activeId);
    } else if ((int32_t)(now-deadline)>=0 && !started) {
      startAlarm(EventType::AutomaticAlarm,activeId,now);
    }
  }
  if (now-lastHeartbeat>=cfg::HEARTBEAT_MS) {
    lastHeartbeat=now;
    submit(make(EventType::Heartbeat,Cause::None,0,now));
  }
}
}
