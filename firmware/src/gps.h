#pragma once
#include "types.h"
namespace gpsSensor {
bool begin();
GpsSnapshot snapshot();
}
