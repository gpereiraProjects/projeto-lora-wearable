#pragma once
#include "types.h"
namespace accelerometer {
bool begin();
AccSnapshot snapshot();
bool takeFall();
}
