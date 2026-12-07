// Phase 1: ESP32 GPS telemetry only. No Tello SDK, arm, takeoff or flight commands.
#include <Arduino.h>
#include <esp_arduino_version.h>
#include <esp_system.h>
#include <time.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <TinyGPS++.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#if __has_include("guardian_tt_config.h")
#include "guardian_tt_config.h"
#else
#include "config.example.h"
#endif
#if ESP_ARDUINO_VERSION < ESP_ARDUINO_VERSION_VAL(2, 0, 17)
#error "Use ESP32 Arduino core 2.0.17 or a newer supported core"
#endif

HardwareSerial gpsUart(2); // UART2 RX=GPIO26; do not use the Tello Serial1 pins.
HardwareSerial telloUart(1); // Internal TT link: RX=GPIO23, TX=GPIO18 at 1 Mbps.
TinyGPSPlus gps;
QueueHandle_t packets;
char bootId[37];
uint32_t sequence = 0;
struct Packet { char json[768]; uint32_t createdAt; };
WiFiUDP telloBridge;
IPAddress telloClientIp;
uint16_t telloClientPort = 0;
char telloReply[128];
size_t telloReplyLength = 0;

#ifndef GUARDIAN_TELLO_BRIDGE_TOKEN
#define GUARDIAN_TELLO_BRIDGE_TOKEN ""
#endif

bool allowedTelloCommand(const String &command) {
  static const char *const allowed[] = {
    "command", "battery?", "speed?", "wifi?", "time?", "sdk?", "hardware?",
    "streamon", "streamoff", "takeoff", "land", "stop",
    "forward 20", "back 20", "left 20", "right 20", "up 20", "down 20", "router"
  };
  for (const char *candidate : allowed) if (command == candidate) return true;
  return false;
}

void forwardTelloReply() {
  while (telloUart.available()) {
    const char value = static_cast<char>(telloUart.read());
    if (value == '\r') continue;
    if (value == '\n') {
      if (!telloReplyLength || !telloClientPort) continue;
      telloReply[telloReplyLength] = '\0';
      String response(telloReply);
      if (response.startsWith("ETT ")) response.remove(0, 4);
      telloBridge.beginPacket(telloClientIp, telloClientPort);
      telloBridge.print(response);
      telloBridge.endPacket();
      telloReplyLength = 0;
      continue;
    }
    if (telloReplyLength + 1 < sizeof(telloReply)) telloReply[telloReplyLength++] = value;
    else telloReplyLength = 0;
  }
}

void processTelloBridge() {
  const int packetLength = telloBridge.parsePacket();
  if (packetLength <= 0 || packetLength > 180) return;
  char packet[181];
  const int length = telloBridge.read(packet, sizeof(packet) - 1);
  if (length <= 0) return;
  packet[length] = '\0';
  const String wire(packet);
  const String prefix = String(GUARDIAN_TELLO_BRIDGE_TOKEN) + "|";
  if (strlen(GUARDIAN_TELLO_BRIDGE_TOKEN) < 16 || !wire.startsWith(prefix)) return;
  const String command = wire.substring(prefix.length());
  if (!allowedTelloCommand(command)) return;
  telloClientIp = telloBridge.remoteIP();
  telloClientPort = telloBridge.remotePort();
  telloReplyLength = 0;
  telloUart.print("[TELLO] ");
  // This is intentionally an opaque command: Wi-Fi credentials remain only in
  // guardian_tt_config.h and are never accepted from the dashboard or logged.
  if (command == "router") {
    // multiwifi is the RoboMaster TT controller command for station/router
    // mode. The generic Tello `ap` command does not configure the TT bridge.
    telloUart.print("multiwifi ");
    telloUart.print(GUARDIAN_WIFI_SSID);
    telloUart.print(' ');
    telloUart.print(GUARDIAN_WIFI_PASSWORD);
  } else telloUart.print(command);
}

void makeBootId() {
  uint8_t bytes[16]; esp_fill_random(bytes, sizeof(bytes));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  snprintf(bootId, sizeof(bootId),
    "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
    bytes[0],bytes[1],bytes[2],bytes[3],bytes[4],bytes[5],bytes[6],bytes[7],
    bytes[8],bytes[9],bytes[10],bytes[11],bytes[12],bytes[13],bytes[14],bytes[15]);
}

void numberOrNull(char *out, size_t size, bool valid, double value, int precision) {
  if (valid && isfinite(value)) snprintf(out, size, "%.*f", precision, value);
  else snprintf(out, size, "null");
}

void queueSample() {
  const bool fix = gps.location.isValid() && gps.location.age() <= 2000;
  char lat[24], lon[24], alt[24], speed[24], satellites[16], hdop[24], age[16], stamp[40];
  numberOrNull(lat,sizeof(lat),fix,gps.location.lat(),7);
  numberOrNull(lon,sizeof(lon),fix,gps.location.lng(),7);
  numberOrNull(alt,sizeof(alt),fix && gps.altitude.isValid() && gps.altitude.age() <= 2000,gps.altitude.meters(),2);
  numberOrNull(speed,sizeof(speed),fix && gps.speed.isValid() && gps.speed.age() <= 2000,gps.speed.mps(),3);
  numberOrNull(satellites,sizeof(satellites),gps.satellites.isValid() && gps.satellites.age() <= 2000,gps.satellites.value(),0);
  numberOrNull(hdop,sizeof(hdop),fix && gps.hdop.isValid() && gps.hdop.age() <= 2000,gps.hdop.hdop(),2);
  if (fix) snprintf(age,sizeof(age),"%lu",(unsigned long)gps.location.age());
  else snprintf(age,sizeof(age),"null");
  if (gps.date.isValid() && gps.time.isValid() && gps.date.year() >= 2024 &&
      gps.date.age() <= 2000 && gps.time.age() <= 2000) {
    snprintf(stamp,sizeof(stamp),"\"%04u-%02u-%02uT%02u:%02u:%02u.%02u0Z\"",
      gps.date.year(),gps.date.month(),gps.date.day(),gps.time.hour(),gps.time.minute(),gps.time.second(),gps.time.centisecond());
  } else snprintf(stamp,sizeof(stamp),"null");
  Packet p{}; p.createdAt = millis();
  const int length = snprintf(p.json,sizeof(p.json),
    "{\"deviceId\":\"drone-tt-01\",\"bootId\":\"%s\",\"sequence\":%lu,\"fix\":%s,"
    "\"latitude\":%s,\"longitude\":%s,\"altitude\":%s,\"speed\":%s,\"satellites\":%s,"
    "\"hdop\":%s,\"fixAgeMs\":%s,\"timestamp\":%s}",
    bootId,(unsigned long)sequence++,fix?"true":"false",lat,lon,alt,speed,satellites,hdop,age,stamp);
  if (length > 0 && (size_t)length < sizeof(p.json)) xQueueOverwrite(packets,&p);
  if (sequence == 0) ESP.restart(); // Avoid reusing a sequence within the same boot ID.
}

int postPacket(const Packet &p) {
  HTTPClient http;
  http.setConnectTimeout(1500); http.setTimeout(1500);
  // Never follow redirects carrying the Authorization header to another host.
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  WiFiClient plain; WiFiClientSecure secure;
  const String url(GUARDIAN_GPS_URL);
  bool begun = false;
  if (url.startsWith("https://") && strlen(GUARDIAN_ROOT_CA) > 0) {
    secure.setCACert(GUARDIAN_ROOT_CA); secure.setHandshakeTimeout(2); begun = http.begin(secure,url);
  } else if (url.startsWith("http://") && GUARDIAN_ALLOW_HTTP) {
    begun = http.begin(plain,url);
  }
  if (!begun) return -100;
  http.addHeader("Content-Type","application/json");
  http.addHeader("Authorization",String("Bearer ") + GUARDIAN_DEVICE_TOKEN);
  const int status = http.POST((uint8_t *)p.json,strlen(p.json));
  http.end(); return status;
}

void senderTask(void *) {
  Packet p;
  while (true) {
    if (xQueueReceive(packets,&p,portMAX_DELAY) != pdTRUE) continue;
    if (WiFi.status() != WL_CONNECTED || (uint32_t)(millis()-p.createdAt) > 2500) continue;
    // Certificate validity requires a clock: never bypass certificate verification.
    if (String(GUARDIAN_GPS_URL).startsWith("https://") && time(nullptr) < 1704067200) {
      static uint32_t lastTimeNotice = 0;
      if ((uint32_t)(millis()-lastTimeNotice) > 15000) {
        lastTimeNotice = millis(); Serial.println("HTTPS: waiting for NTP time synchronization");
      }
      continue;
    }
    int status = postPacket(p);
    // An ambiguous response retries the exact payload once: no duplicate lastSeen update.
    if ((status < 0 || status >= 500) && (uint32_t)(millis()-p.createdAt) < 2500) {
      vTaskDelay(pdMS_TO_TICKS(250)); status = postPacket(p);
    }
    Serial.printf("GPS HTTP status: %d\n",status); // Never log the token or Wi-Fi password.
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("LoRa Guardian TT GPS - HTTPS telemetry");
  // Do not initialise RMTT peripherals here: they can claim GPIO26, used by GPS UART.
  if (strlen(GUARDIAN_DEVICE_TOKEN) < 32 || String(GUARDIAN_WIFI_SSID) == "CHANGE_ME") {
    Serial.println("Configure guardian_tt_config.h before connecting the module.");
    while (true) delay(1000);
  }
  makeBootId();
  gpsUart.setRxBufferSize(2048);
  gpsUart.begin(GUARDIAN_GPS_BAUD,SERIAL_8N1,26,-1); // GPS TX -> GPIO26; common GND; no TX required.
  telloUart.setRxBufferSize(1024);
  telloUart.begin(1000000, SERIAL_8N1, 23, 18);
  WiFi.mode(WIFI_AP_STA); WiFi.setAutoReconnect(true);
  if (WiFi.softAP(GUARDIAN_TT_AP_SSID, GUARDIAN_TT_AP_PASSWORD))
    Serial.printf("ESP32 access point ready: %s\n", GUARDIAN_TT_AP_SSID);
  else
    Serial.println("Unable to start ESP32 access point");
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED)
      Serial.printf("Wi-Fi disconnected; reason=%u\n", info.wifi_sta_disconnected.reason);
    else if (event == ARDUINO_EVENT_WIFI_STA_GOT_IP)
      Serial.println("Wi-Fi connected; synchronizing time for HTTPS");
  });
  WiFi.begin(GUARDIAN_WIFI_SSID,GUARDIAN_WIFI_PASSWORD);
  telloBridge.begin(8889);
  Serial.println(strlen(GUARDIAN_TELLO_BRIDGE_TOKEN) >= 16
    ? "Tello command bridge ready on UDP 8889" : "Tello command bridge disabled: set GUARDIAN_TELLO_BRIDGE_TOKEN");
  configTime(0,0,"pool.ntp.org","time.cloudflare.com");
  packets = xQueueCreate(1,sizeof(Packet));
  if (!packets || xTaskCreate(senderTask,"gps-http",8192,nullptr,1,nullptr) != pdPASS) {
    Serial.println("Unable to create GPS sender"); while (true) delay(1000);
  }
}

void loop() {
  processTelloBridge();
  forwardTelloReply();
  while (gpsUart.available()) gps.encode(gpsUart.read());
  static uint32_t lastSample = 0, lastReconnect = 0;
  static uint32_t lastDiagnostics = 0;
  const uint32_t now = millis();
  if ((uint32_t)(now-lastSample) >= 2000) {
    lastSample = now; queueSample();
  }
  if (WiFi.status() != WL_CONNECTED && (uint32_t)(now-lastReconnect) >= 10000) {
    lastReconnect = now; WiFi.reconnect();
  }
  if ((uint32_t)(now-lastDiagnostics) >= 10000) {
    lastDiagnostics = now;
    Serial.printf("Wi-Fi status=%d; NMEA chars=%lu; clock ready=%s\n", (int)WiFi.status(),
      (unsigned long)gps.charsProcessed(), time(nullptr) >= 1704067200 ? "yes" : "no");
  }
  delay(1); // GPS parsing remains independent of HTTP/TLS latency.
}
