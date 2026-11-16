#pragma once
#include "types.h"
namespace lorawan {
bool begin();
bool enqueue(const Event& event);
bool joined();
int16_t lastError();
uint32_t sentCount();
}
