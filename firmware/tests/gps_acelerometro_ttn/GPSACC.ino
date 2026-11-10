#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include <RadioLib.h>
#include <TinyGPS++.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Preferences.h>
#include "credentials.h"  // Mantem o ficheiro original na pasta do sketch

// Pinout herdado do teu sketch; confirma na revisao da tua placa.
constexpr int LORA_SCK = 5, LORA_MISO = 19, LORA_MOSI = 27;
constexpr int LORA_CS = 18, LORA_DIO0 = 26, LORA_RST = 14, LORA_DIO1 = 33;
constexpr int OLED_SDA = 21, OLED_SCL = 22;
constexpr int GPS_RX = 17, GPS_TX = 16; // GPS TX -> ESP32 GPIO17; GPS RX -> GPIO16
constexpr int ACC_X = 35, ACC_Y = 34, ACC_Z = 39;
constexpr unsigned long UPLINK_INTERVAL_MS = 10UL * 60UL * 1000UL;
constexpr uint32_t MAX_TEST_UPLINKS = 3;
constexpr uint8_t MAX_JOIN_ATTEMPTS = 3;
constexpr unsigned long GPS_MAX_AGE_MS = 10000UL;

SX1276 radio = new Module(LORA_CS, LORA_DIO0, LORA_RST, LORA_DIO1);
const LoRaWANBand_t region = EU868;
LoRaWANNode node(&radio, &region, 0);
HardwareSerial gpsPort(2);
TinyGPSPlus gps;
Adafruit_SSD1306 display(128, 64, &Wire, -1);
Preferences nonceStore;
bool displayReady = false;
bool joined = false;
bool radioReady = false;
unsigned long lastUplinkMs = 0;
unsigned long lastJoinAttemptMs = 0;
unsigned long lastDisplayMs = 0;
uint32_t uplinks = 0;
uint32_t uplinkAttempts = 0;
uint8_t joinAttempts = 0;

bool restoreNonces() {
  // A abertura para leitura falha no primeiro arranque, quando o namespace ainda nao existe.
  if (!nonceStore.begin("lorawan", false)) {
    Serial.println("NVS: nao foi possivel abrir/criar o namespace lorawan");
    return false;
  }
  if (!nonceStore.isKey("nonces")) {
    nonceStore.end();
    Serial.println("Sem DevNonce guardado; primeiro arranque desta versao");
    return true;
  }
  uint8_t buffer[RADIOLIB_LORAWAN_NONCES_BUF_SIZE];
  const size_t count = nonceStore.getBytes("nonces", buffer, sizeof(buffer));
  nonceStore.end();
  if (count != sizeof(buffer)) {
    Serial.printf("DevNonce guardado: tamanho inesperado (%u de %u bytes)\n",
                  static_cast<unsigned>(count), static_cast<unsigned>(sizeof(buffer)));
    return false;
  }
  const int16_t result = node.setBufferNonces(buffer);
  if (result != RADIOLIB_ERR_NONE) {
    Serial.printf("DevNonce guardado invalido: %d\n", result);
    return false;
  }
  Serial.println("DevNonce anterior restaurado");
  return true;
}

bool saveNonces() {
  uint8_t buffer[RADIOLIB_LORAWAN_NONCES_BUF_SIZE];
  memcpy(buffer, node.getBufferNonces(), sizeof(buffer));
  if (!nonceStore.begin("lorawan", false)) return false;
  const size_t count = nonceStore.putBytes("nonces", buffer, sizeof(buffer));
  nonceStore.end();
  return count == sizeof(buffer);
}

void showStatus(const String& a, const String& b = "") {
  Serial.println(a);
  if (b.length()) Serial.println(b);
  if (!displayReady) return;
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("TTN EU868 GPS + ADXL");
  display.println();
  display.println(a);
  display.println(b);
  display.display();
}

void putI32(uint8_t* p, int32_t v) {
  uint32_t u = (uint32_t)v;
  p[0] = (uint8_t)(u >> 24);
  p[1] = (uint8_t)(u >> 16);
  p[2] = (uint8_t)(u >> 8);
  p[3] = (uint8_t)u;
}
void putI16(uint8_t* p, int16_t v) {
  uint16_t u = (uint16_t)v;
  p[0] = (uint8_t)(u >> 8);
  p[1] = (uint8_t)u;
}
uint16_t readMv(int pin) {
  // Media simples para reduzir ruido no ADC.
  uint32_t sum = 0;
  for (int i = 0; i < 8; ++i) sum += analogReadMilliVolts(pin);
  return (uint16_t)(sum / 8);
}

void tryJoin() {
  if (joinAttempts >= MAX_JOIN_ATTEMPTS) return;
  ++joinAttempts;
  lastJoinAttemptMs = millis();
  showStatus("A efetuar OTAA...");
  int16_t result = node.activateOTAA();
  // Guardar o contador apos cada tentativa, mesmo se o join for recusado.
  if (!saveNonces()) {
    radioReady = false;
    showStatus("Erro ao guardar DevNonce", "Parar para evitar reutilizacao");
    return;
  }
  if (result == RADIOLIB_LORAWAN_NEW_SESSION ||
      result == RADIOLIB_LORAWAN_SESSION_RESTORED) {
    joined = true;
    showStatus("OTAA concluido", "A enviar teste");
  } else {
    showStatus("OTAA sem sucesso", String("Codigo: ") + result);
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Wire.begin(OLED_SDA, OLED_SCL);
  displayReady = display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  gpsPort.begin(9600, SERIAL_8N1, GPS_RX, GPS_TX);
  analogReadResolution(12);
  analogSetPinAttenuation(ACC_X, ADC_11db);
  analogSetPinAttenuation(ACC_Y, ADC_11db);
  analogSetPinAttenuation(ACC_Z, ADC_11db);

  SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_CS);
  int16_t result = radio.begin(868.0);
  if (result != RADIOLIB_ERR_NONE) {
    showStatus("Erro no SX1276", String(result));
    return;
  }
  result = node.beginOTAA(TTN_JOIN_EUI, TTN_DEV_EUI, nullptr, TTN_APP_KEY);
  if (result != RADIOLIB_ERR_NONE) {
    showStatus("Erro beginOTAA", String(result));
    return;
  }
  if (!restoreNonces()) {
    showStatus("Erro ao ler DevNonce", "Verificar memoria NVS");
    return;
  }
  radioReady = true;
  tryJoin();
}

void loop() {
  while (gpsPort.available()) gps.encode(gpsPort.read());

  if (!radioReady) {
    delay(1000);
    return;
  }

  if (!joined) {
    // Tentativas espaciadas; RadioLib pode gerir temporizacao de duty cycle.
    if (joinAttempts < MAX_JOIN_ATTEMPTS && millis() - lastJoinAttemptMs >= 120000UL) tryJoin();
    delay(5);
    return;
  }

  if (millis() - lastDisplayMs >= 5000UL) {
    lastDisplayMs = millis();
    if (gps.location.isValid() && gps.location.age() <= GPS_MAX_AGE_MS) {
      showStatus("GPS FIX", String(gps.satellites.value()) + " satelites");
    } else {
      showStatus("A aguardar GPS FIX");
    }
  }

  if (uplinkAttempts >= MAX_TEST_UPLINKS) return;
  if (uplinkAttempts > 0 && millis() - lastUplinkMs < UPLINK_INTERVAL_MS) return;

  // Enviar tambem sem fix GPS para testar LoRaWAN e o acelerometro.
  const bool gpsOk = gps.location.isValid() && gps.location.age() <= GPS_MAX_AGE_MS;

  // Payload 20 bytes, big-endian:
  // 0..3 lat * 1e6; 4..7 lon * 1e6; 8..9 alt * 10 (m);
  // 10..11 velocidade * 100 (km/h); 12 satelites;
  // 13..14 X mV; 15..16 Y mV; 17..18 Z mV;
  // 19 flags: bit0 GPS valido, bit1 alt valida, bit2 speed valida.
  uint8_t payload[20] = {};
  putI32(payload, gpsOk ? (int32_t)lround(gps.location.lat() * 1000000.0) : 0);
  putI32(payload + 4, gpsOk ? (int32_t)lround(gps.location.lng() * 1000000.0) : 0);
  bool altOk = gpsOk && gps.altitude.isValid() && gps.altitude.age() <= GPS_MAX_AGE_MS;
  bool speedOk = gpsOk && gps.speed.isValid() && gps.speed.age() <= GPS_MAX_AGE_MS;
  putI16(payload + 8, altOk ? (int16_t)constrain(lround(gps.altitude.meters() * 10.0), -32768L, 32767L) : 0);
  putI16(payload + 10, speedOk ? (int16_t)constrain(lround(gps.speed.kmph() * 100.0), 0L, 32767L) : 0);
  payload[12] = gps.satellites.isValid() && gps.satellites.age() <= GPS_MAX_AGE_MS
                  ? (uint8_t)min(gps.satellites.value(), 255UL) : 0;
  putI16(payload + 13, (int16_t)readMv(ACC_X));
  putI16(payload + 15, (int16_t)readMv(ACC_Y));
  putI16(payload + 17, (int16_t)readMv(ACC_Z));
  payload[19] = (gpsOk ? 1 : 0) | (altOk ? 2 : 0) | (speedOk ? 4 : 0);

  // Marca a tentativa antes de transmitir para evitar repeticoes rapidas.
  lastUplinkMs = millis();
  ++uplinkAttempts;
  int16_t result = node.sendReceive(payload, sizeof(payload), 1);
  if (result < RADIOLIB_ERR_NONE) {
    showStatus("Erro no uplink", String(result));
  } else {
    ++uplinks;
    Serial.printf("Uplink #%lu: GPS=%s lat=%.6f lon=%.6f X=%umV Y=%umV Z=%umV\n",
      (unsigned long)uplinks, gpsOk ? "valido" : "sem fix", gpsOk ? gps.location.lat() : 0.0, gpsOk ? gps.location.lng() : 0.0,
      (unsigned)((payload[13] << 8) | payload[14]),
      (unsigned)((payload[15] << 8) | payload[16]),
      (unsigned)((payload[17] << 8) | payload[18]));
    showStatus("Uplink enviado", String("Pacote #") + uplinks);
  }
}
