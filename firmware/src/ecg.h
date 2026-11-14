#pragma once
#include "types.h"
namespace ecg {
bool begin();
EcgSnapshot snapshot();
bool takeAnomaly();
uint8_t meanBpm();
void clearMeanBpm();
}
