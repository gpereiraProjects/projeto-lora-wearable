#pragma once
#include <cstdint>
constexpr int MSBFIRST = 1, SPI_MODE0 = 0;
struct SPISettings { SPISettings(uint32_t, int, int) {} };
struct SPIClass { void begin(int, int, int, int) {} };
inline SPIClass SPI;
