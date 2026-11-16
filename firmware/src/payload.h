#pragma once
#include "types.h"
namespace payload {
constexpr size_t LENGTH=24;
void encode(const Event& event,uint8_t out[LENGTH]);
}
