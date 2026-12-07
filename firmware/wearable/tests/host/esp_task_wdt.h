#pragma once
using esp_err_t = int;
#ifndef HOST_ESP_OK
#define HOST_ESP_OK
constexpr int ESP_OK = 0;
#endif
constexpr int ESP_ERR_INVALID_STATE = 1;
constexpr unsigned portNUM_PROCESSORS = 2;
struct esp_task_wdt_config_t { unsigned timeout_ms, idle_core_mask; bool trigger_panic; };
inline int esp_task_wdt_reconfigure(const esp_task_wdt_config_t*) { return ESP_OK; }
inline int esp_task_wdt_init(const esp_task_wdt_config_t*) { return ESP_OK; }
