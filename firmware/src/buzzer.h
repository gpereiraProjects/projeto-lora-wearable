#pragma once
#include <Arduino.h>
namespace buzzer {
void begin();
void warning(uint32_t now);
void alarm(uint32_t now);
void stop();
void update(uint32_t now);
}
