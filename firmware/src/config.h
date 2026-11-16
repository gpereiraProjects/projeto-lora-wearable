#pragma once
#include <Arduino.h>

namespace cfg {
constexpr int LORA_SCK=5, LORA_MISO=19, LORA_MOSI=27, LORA_CS=18;
constexpr int LORA_DIO0=26, LORA_RESET=14, LORA_DIO1=33;
constexpr int OLED_SDA=21, OLED_SCL=22;
constexpr int GPS_RX=17, GPS_TX=16;
constexpr int ACC_X=4, ACC_Y=34, ACC_Z=39;
constexpr int ECG=36, BUTTON=13, BUZZER=23;
constexpr uint32_t ECG_STACK_BYTES=6144, ACC_STACK_BYTES=4096;
constexpr uint32_t GPS_STACK_BYTES=4096, NETWORK_STACK_BYTES=8192;
constexpr uint8_t ECG_PRIORITY=5, ACC_PRIORITY=4, GPS_PRIORITY=2, NETWORK_PRIORITY=2;
constexpr uint32_t MAIN_POLL_MS=10, DISPLAY_PERIOD_MS=1000, DIAG_PERIOD_MS=5000;
constexpr uint32_t ECG_PERIOD_US=5000;       // 200 Hz, a confirmar na placa
constexpr uint32_t ACC_PERIOD_MS=10;         // 100 Hz, a confirmar na placa
constexpr uint32_t ECG_GAP_US=20000;
constexpr uint32_t ECG_STARTUP_MS=10000;
constexpr uint32_t GPS_MAX_AGE_MS=10000;
constexpr uint32_t HEARTBEAT_MS=30UL*60UL*1000UL;
constexpr uint32_t CANCEL_WINDOW_MS=7000;
constexpr uint32_t CANCEL_HOLD_MS=2500;
constexpr uint32_t ARM_HOLD_MS=1500;
constexpr uint32_t ARM_SECOND_PRESS_MS=4000;
constexpr uint32_t BUTTON_DEBOUNCE_MS=35;
constexpr uint32_t BUZZER_LIMIT_MS=30000;
constexpr uint32_t MORSE_DOT_MS=150, BUZZER_WARN_ON_MS=500, BUZZER_WARN_OFF_MS=1000;
constexpr uint32_t BUZZER_ALARM_ON_MS=1000, BUZZER_ALARM_OFF_MS=5000;
constexpr uint32_t JOIN_RETRY_MS=120000;
constexpr uint32_t JOIN_RETRY_MAX_MS=60UL*60UL*1000UL;
constexpr uint32_t NETWORK_RETRY_MS=60000;
constexpr uint8_t FPORT=3;
constexpr uint32_t GPS_BAUD=9600, GPS_RX_BUFFER=1024;

// Valores experimentais: recalibrar e validar com movimentos controlados.
constexpr float ACC_SUPPLY_MV=3300.0f;
constexpr float ACC_ZERO_MV=ACC_SUPPLY_MV/2.0f;
constexpr float ACC_MV_PER_G=ACC_SUPPLY_MV*0.1f;
constexpr float FREEFALL_G=0.5f;
constexpr uint32_t FREEFALL_MS=80;
constexpr uint32_t IMPACT_WINDOW_MS=500;
constexpr float IMPACT_G=2.3f;
constexpr uint32_t STILL_MS=3000;
constexpr float STILL_DELTA_G=0.18f;
constexpr float ACTIVITY_THRESHOLD_G=0.08f;
constexpr uint32_t FALL_COOLDOWN_MS=10000;

// Heuristicas de prototipo, sem valor diagnostico.
constexpr uint8_t ECG_MIN_BPM=40, ECG_MAX_BPM=180;
constexpr uint16_t ECG_QUALITY_MIN_SAMPLES=150, ECG_QUALITY_MIN_SPAN=30;
constexpr uint16_t ECG_QUALITY_MAX_SPAN=2000, ECG_CLIP_LOW=20, ECG_CLIP_HIGH=4000;
constexpr uint32_t ECG_SIGNAL_STABLE_MS=2000, ECG_ALARM_COOLDOWN_MS=60000;
constexpr uint8_t ECG_BPM_SHIFT=35;
constexpr uint32_t ECG_CHANGE_MS=15000;
constexpr uint32_t ECG_RR_IRREGULAR_MS=15000;
constexpr float ECG_RR_CV=0.25f;
}
