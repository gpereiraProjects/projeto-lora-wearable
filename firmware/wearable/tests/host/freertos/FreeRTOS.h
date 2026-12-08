#pragma once
#include <cassert>
#include <cstdint>
using BaseType_t = int;
using TickType_t = uint32_t;
constexpr int pdTRUE = 1, pdFALSE = 0, pdPASS = 1;
constexpr uint32_t portMAX_DELAY = UINT32_MAX;
#define pdMS_TO_TICKS(ms) (ms)
#define configASSERT(condicao) assert(condicao)

constexpr int portTICK_PERIOD_MS = 1;

using StackType_t = uint8_t; // Arduino-ESP32 3.3.12 / Xtensa IDF: stack em bytes.
#define portBYTE_ALIGNMENT 16
struct StaticTask_t {};
struct portMUX_TYPE {};
#define portMUX_INITIALIZER_UNLOCKED {}
inline unsigned profundidadeCriticaTeste = 0;
inline void portENTER_CRITICAL(portMUX_TYPE*) { ++profundidadeCriticaTeste; }
inline void portEXIT_CRITICAL(portMUX_TYPE*) { assert(profundidadeCriticaTeste); --profundidadeCriticaTeste; }
