#pragma once
#include <Arduino.h>
namespace events {
void begin();
void update(uint32_t now);
const char* status();
}
