#pragma once
// Copy to guardian_tt_config.h; never commit Wi-Fi credentials or the device token.
#define GUARDIAN_WIFI_SSID "CHANGE_ME"
#define GUARDIAN_WIFI_PASSWORD "CHANGE_ME"
#define GUARDIAN_TT_AP_SSID "RMTT-Guardian"
#define GUARDIAN_TT_AP_PASSWORD "CHANGE_ME"
// Generate a random value of at least 16 characters. It must match TELLO_RELAY_TOKEN on the backend PC.
#define GUARDIAN_TELLO_BRIDGE_TOKEN "CHANGE_ME"
// Effective Express endpoint, not the React/Vite port. Use the server's LAN IP.
#define GUARDIAN_GPS_URL "http://192.168.1.100:3001/api/ingest/drones/drone-tt-01/gps"
#define GUARDIAN_DEVICE_TOKEN "CHANGE_ME"
// Set true only for an isolated trusted LAN test. Prefer HTTPS outside that LAN.
#define GUARDIAN_ALLOW_HTTP false
// For HTTPS paste the PEM root certificate for the actual backend certificate.
#define GUARDIAN_ROOT_CA ""
#define GUARDIAN_GPS_BAUD 9600
