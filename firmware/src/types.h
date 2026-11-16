#pragma once
#include <Arduino.h>

enum class Cause : uint8_t { None=0, Fall=1, Cardiac=2, Both=3 };
enum class EventType : uint8_t { ManualSos=1, AutomaticAlarm=2, Cancelled=3, Heartbeat=4 };

struct EcgSnapshot {
  bool signal=false, bpmValid=false, anomaly=false, startupComplete=false;
  uint8_t bpm=0, referenceBpm=0;
  uint32_t samples=0, gaps=0, lastSampleMs=0;
};
struct AccSnapshot {
  bool fall=false, active=false;
  float magnitude=0;
  uint32_t samples=0, gaps=0, lastSampleMs=0;
};
struct GpsSnapshot {
  bool fix=false, timeValid=false;
  int32_t latE6=0, lonE6=0;
  uint32_t epoch=0, lastFixMs=0, chars=0, checksums=0;
};
struct Event {
  EventType type=EventType::Heartbeat;
  Cause cause=Cause::None;
  uint32_t id=0, occurredMs=0, epoch=0;
  uint8_t bpm=0, referenceBpm=0, cancelElapsedSeconds=0;
  bool bpmValid=false;
  GpsSnapshot gps;
};
