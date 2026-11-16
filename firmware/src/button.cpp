#include "button.h"
#include "config.h"
namespace {
bool armed=false, stable=false, lastRaw=false, armReady=false, sosReady=false;
bool firstTap=false, holdConsumed=false;
uint32_t rawChanged=0, pressedAt=0, firstTapAt=0;
}
namespace button {
void begin() { pinMode(cfg::BUTTON, INPUT_PULLUP); }
void setArmed(bool value) { armed=value; firstTap=false; armReady=false; sosReady=false; holdConsumed=false; }
bool pressed() { return stable; }
void update(uint32_t now) {
  bool raw=digitalRead(cfg::BUTTON)==LOW;
  if (raw!=lastRaw) { lastRaw=raw; rawChanged=now; }
  if (raw!=stable && now-rawChanged>=cfg::BUTTON_DEBOUNCE_MS) {
    stable=raw;
    if (stable) {
      pressedAt=now; holdConsumed=false;
      if (armed) sosReady=true;
    } else if (!armed && !holdConsumed) {
      firstTap=true; firstTapAt=now;
    }
  }
  if (!armed && firstTap && now-firstTapAt>cfg::ARM_SECOND_PRESS_MS) firstTap=false;
  if (!armed && stable && firstTap && pressedAt>firstTapAt &&
      now-pressedAt>=cfg::ARM_HOLD_MS) {
    armReady=true; holdConsumed=true; firstTap=false;
  }
}
bool takeArm() { bool v=armReady; armReady=false; return v; }
bool takeSos() { bool v=sosReady; sosReady=false; return v; }
bool cancelStartedWithin(uint32_t start,uint32_t deadline) {
  return stable && (int32_t)(pressedAt-start)>=0 && (int32_t)(pressedAt-deadline)<0;
}
bool cancelCompleted(uint32_t now) { return stable && now-pressedAt>=cfg::CANCEL_HOLD_MS; }
}
