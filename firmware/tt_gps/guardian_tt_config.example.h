#pragma once
// Create guardian_tt_config.h from this template (or npm run device:tt:provision).
// Never commit the private config or share a compiled binary containing credentials.
// Interface A: main 2.4 GHz router/hotspot used by the backend, NOT the Tello AP.
#define GUARDIAN_WIFI_SSID "CHANGE_ME_WIFI_SSID"
#define GUARDIAN_WIFI_PASSWORD "CHANGE_ME_DEV_ONLY"
// TT_HTTPS_HOST is the PC's Interface A IPv4; certificate SAN must match this address.
// HTTPS GPS ingress (3443), not Vite (5173), nor the Tello Interface B (192.168.10.x).
#define GUARDIAN_GPS_URL "https://example.invalid:3443/api/ingest/drones/drone-tt-01/gps"
// Raw Bearer token here; only its SHA-256 goes in backend DRONE_TT_TOKEN_SHA256.
#define GUARDIAN_TT_AP_SSID "CHANGE_ME_WIFI_SSID"
#define GUARDIAN_TT_AP_PASSWORD "CHANGE_ME_DEV_ONLY"
// Generate a random value of at least 16 characters. It must match TELLO_RELAY_TOKEN on the backend PC.
#define GUARDIAN_TELLO_BRIDGE_TOKEN "CHANGE_ME_DEV_ONLY"
#define GUARDIAN_DEVICE_TOKEN "CHANGE_ME_DEV_ONLY"
// Set true only for an isolated trusted LAN test. Prefer HTTPS outside that LAN.
#define GUARDIAN_ALLOW_HTTP false
// Paste the PEM CA that issued the HTTPS server certificate, e.g. R"PEM(... )PEM".
// TLS validation is mandatory. NTP, or recent coherent GNSS UTC, supplies the clock.
#define GUARDIAN_ROOT_CA ""
#define GUARDIAN_GPS_BAUD 9600
// Native TT RGB: R=GPIO32, G=GPIO33, B=GPIO25 (three PWM pins, not NeoPixel).
// Keep GPIO26 for GPS RX; do not use flash pins 16/17, internal UART 23/18 or I2C.
#define GUARDIAN_RGB_RED_PIN 32
#define GUARDIAN_RGB_GREEN_PIN 33
#define GUARDIAN_RGB_BLUE_PIN 25
