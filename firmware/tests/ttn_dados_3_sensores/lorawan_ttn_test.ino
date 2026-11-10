#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include <RadioLib.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "credentials.h"

// LILYGO T3 V1.3 / SX1276: confirmar a revisão impressa na placa.
constexpr int PIN_LORA_SCK = 5;
constexpr int PIN_LORA_MISO = 19;
constexpr int PIN_LORA_MOSI = 27;
constexpr int PIN_LORA_CS = 18;
constexpr int PIN_LORA_DIO0 = 26;
constexpr int PIN_LORA_RST = 14;
constexpr int PIN_LORA_DIO1 = 33;
constexpr int PIN_OLED_SDA = 21;
constexpr int PIN_OLED_SCL = 22;
constexpr unsigned long UPLINK_INTERVAL_MS = 10UL * 60UL * 1000UL;
constexpr uint16_t MAX_TEST_UPLINKS = 3;

SX1276 radio = new Module(PIN_LORA_CS, PIN_LORA_DIO0, PIN_LORA_RST, PIN_LORA_DIO1);
const LoRaWANBand_t region = EU868;
LoRaWANNode node(&radio, &region, 0);
Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool displayReady = false;
bool joined = false;
uint16_t sequence = 0;
unsigned long lastUplinkMs = 0;
unsigned long lastDiagnosticMs = 0;
char lastError[64] = "";

void status(const char* line1, const char* line2 = nullptr) {
  Serial.println(line1);
  if (line2 != nullptr) Serial.println(line2);
  if (!displayReady) return;
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("LoRaWAN / TTN EU868");
  display.println();
  display.println(line1);
  if (line2 != nullptr) display.println(line2);
  display.display();
}

void fail(const char* stage, int16_t code) {
  char detail[24];
  snprintf(detail, sizeof(detail), "Erro: %d", code);
  snprintf(lastError, sizeof(lastError), "%s (%d)", stage, code);
  status(stage, detail);
}

void setup() {
  Serial.begin(115200);
  Serial.println("BOOT: teste LoRaWAN iniciado");
  delay(1000);
  Serial.println("A iniciar OLED...");
  Wire.begin(PIN_OLED_SDA, PIN_OLED_SCL);
  displayReady = display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  Serial.println(displayReady ? "OLED detetado" : "OLED nao detetado; continuar pelo Serial");
  status("A iniciar radio...");

  SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI, PIN_LORA_CS);
  // Inicialização em MHz, compatível com versões da RadioLib sem RADIOLIB_UNIT_MEGA.
  int16_t result = radio.begin(868.0);
  if (result != RADIOLIB_ERR_NONE) {
    fail("Falha no radio", result);
    return;
  }

  // LoRaWAN 1.0.x usa AppKey; NwkKey inexistente e passado como nullptr.
  result = node.beginOTAA(TTN_JOIN_EUI, TTN_DEV_EUI, nullptr, TTN_APP_KEY);
  if (result != RADIOLIB_ERR_NONE) {
    fail("Falha OTAA", result);
    return;
  }

  status("A entrar na TTN...");
  result = node.activateOTAA();
  if (result != RADIOLIB_LORAWAN_NEW_SESSION &&
      result != RADIOLIB_LORAWAN_SESSION_RESTORED) {
    fail("Join recusado/sem resposta", result);
    return;
  }
  joined = true;
  status("Join concluido", "A enviar TEST");
}

void loop() {
  if (!joined) {
    if (lastError[0] != '\0' && millis() - lastDiagnosticMs >= 5000UL) {
      Serial.println(lastError);
      lastDiagnosticMs = millis();
    }
    delay(1000);
    return;
  }
  if (sequence >= MAX_TEST_UPLINKS) {
    delay(1000);
    return;
  }
  if (sequence > 0 && millis() - lastUplinkMs < UPLINK_INTERVAL_MS) {
    delay(1000);
    return;
  }

  // Payload fixo 'TEST' (hex 54 45 53 54, Base64 VEVTVA==).
  // Unconfirmed uplink na porta 1; o estado 0 indica envio sem downlink.
  const uint8_t payload[] = {'T', 'E', 'S', 'T'};
  ++sequence;
  int16_t result = node.sendReceive(payload, sizeof(payload), 1);
  lastUplinkMs = millis();
  if (result < RADIOLIB_ERR_NONE) {
    fail("Falha no uplink", result);
  } else {
    char detail[24];
    snprintf(detail, sizeof(detail), "TEST #%u enviado", sequence);
    status("Uplink enviado", detail);
  }
}
