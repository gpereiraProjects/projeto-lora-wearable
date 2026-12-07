#pragma once
using esp_timer_handle_t = void*;
#ifndef HOST_ESP_OK
#define HOST_ESP_OK
constexpr int ESP_OK = 0;
#endif
struct esp_timer_create_args_t { void (*callback)(void*) = nullptr; const char* name = nullptr; };
inline int resultadoTimerTeste = 0;
inline int esp_timer_create(const esp_timer_create_args_t*, esp_timer_handle_t* destino) {
  *destino = (void*)1; return resultadoTimerTeste;
}
inline int esp_timer_start_periodic(esp_timer_handle_t, unsigned) { return ESP_OK; }

inline int esp_timer_delete(esp_timer_handle_t) { return 0; }
inline int64_t esp_timer_get_time() { return (int64_t)relogioTeste * 1000; }
