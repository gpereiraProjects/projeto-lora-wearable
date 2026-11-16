#pragma once
#include <Arduino.h>
namespace button {
void begin();
void update(uint32_t now);
bool takeArm();
bool takeSos();
bool cancelStartedWithin(uint32_t start,uint32_t deadline);
bool cancelCompleted(uint32_t now);
bool pressed();
void setArmed(bool value);
}
