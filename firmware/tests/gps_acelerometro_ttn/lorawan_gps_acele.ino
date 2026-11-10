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
constexpr unsigned long GPS_FIRST_FIX_WAIT_MS = 3UL * 60UL * 1000UL;
constexpr uint8_t MAX_TEST_UPLINKS = 3;
constexpr uint8_t PAYLOAD_FORMAT_V1_FLAG = 0x10; // bytes 13..18: picos com sinal em mg
constexpr float ACC_SENSITIVITY_MV_PER_G = 330.0f; // ADXL335 tipico com alimentacao a 3,3 V; confirmar Vcc
constexpr float ACC_ALERT_DELTA_G = 1.5f; // variacao face ao repouso; nao e deteccao de queda validada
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
unsigned long joinedAtMs = 0;
uint32_t uplinks = 0;
uint32_t uplinkAttempts = 0;
uint8_t joinAttempts = 0;
float accZero[3] = {0, 0, 0};
bool accCalibrated = false;
float accPeak[3] = {0, 0, 0};
uint16_t accLastMv[3] = {0, 0, 0};
bool accAlert = false;
unsigned long lastAccSampleMs = 0;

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

void calibrateAcc() {
  const int pins[3] = {ACC_X, ACC_Y, ACC_Z};
  float sums[3] = {0, 0, 0};
  showStatus("Calibrar ACC", "Manter imovel 3 s");
  for (int n = 0; n < 150; ++n) {
    for (int i = 0; i < 3; ++i) sums[i] += readMv(pins[i]);
    while (gpsPort.available()) gps.encode(gpsPort.read());
    delay(20);
  }
  for (int i = 0; i < 3; ++i) {
    accZero[i] = sums[i] / 150.0f;
    accLastMv[i] = (uint16_t)lroundf(accZero[i]);
  }
  accCalibrated = true;
  Serial.printf("Referencia ACC mV: %.1f %.1f %.1f\n", accZero[0], accZero[1], accZero[2]);
}
void sampleAcc() {
  if (!accCalibrated || millis() - lastAccSampleMs < 100UL) return;
  lastAccSampleMs = millis();
  const int pins[3] = {ACC_X, ACC_Y, ACC_Z};
  float magnitudeSq = 0;
  for (int i = 0; i < 3; ++i) {
    accLastMv[i] = readMv(pins[i]);
    float deltaG = (accLastMv[i] - accZero[i]) / ACC_SENSITIVITY_MV_PER_G;
    if (fabsf(deltaG) > fabsf(accPeak[i])) accPeak[i] = deltaG;
    magnitudeSq += deltaG * deltaG;
  }
  if (magnitudeSq >= ACC_ALERT_DELTA_G * ACC_ALERT_DELTA_G) accAlert = true;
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
    joinedAtMs = millis();
    showStatus("OTAA concluido", "A aguardar GPS");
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

  calibrateAcc();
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
  sampleAcc();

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
    const bool recentFix = gps.location.isValid() && gps.location.age() <= GPS_MAX_AGE_MS;
    Serial.printf("GPS: chars=%lu frases_com_fix=%lu checksum_err=%lu fix_recente=%d idade_ms=%lu sat=%lu\n",
                  (unsigned long)gps.charsProcessed(),
                  (unsigned long)gps.sentencesWithFix(),
                  (unsigned long)gps.failedChecksum(), recentFix ? 1 : 0,
                  gps.location.isValid() ? (unsigned long)gps.location.age() : 0UL,
                  gps.satellites.isValid() ? (unsigned long)gps.satellites.value() : 0UL);
    if (recentFix) {
      showStatus("GPS FIX", String(gps.satellites.value()) + " satelites");
    } else {
      showStatus("A aguardar GPS FIX", String(gps.charsProcessed()) + " chars NMEA");
    }
  }

  if (uplinkAttempts >= MAX_TEST_UPLINKS) return;
  if (uplinkAttempts > 0 && millis() - lastUplinkMs < UPLINK_INTERVAL_MS) return;

  const bool gpsOk = gps.location.isValid() && gps.location.age() <= GPS_MAX_AGE_MS;
  // Esperar por um fix antes do primeiro uplink; depois do prazo, enviar um
  // pacote de diagnostico com o bit GPS valido a zero.
  if (uplinkAttempts == 0 && !gpsOk && millis() - joinedAtMs < GPS_FIRST_FIX_WAIT_MS) return;

  // Payload 20 bytes, big-endian:
  // 0..3 lat * 1e6; 4..7 lon * 1e6; 8..9 alt * 10 (m);
  // 10..11 velocidade * 100 (km/h); 12 satelites;
  // 13..14 X variacao em milig; 15..16 Y; 17..18 Z (picos com sinal);
  // 19 flags: bit0 GPS, bit1 altitude, bit2 velocidade, bit3 alerta,
  // bit4 formato v1 (bytes 13..18 = picos de variacao em mg).
  uint8_t payload[20] = {};
  putI32(payload, gpsOk ? (int32_t)lround(gps.location.lat() * 1000000.0) : 0);
  putI32(payload + 4, gpsOk ? (int32_t)lround(gps.location.lng() * 1000000.0) : 0);
  bool altOk = gpsOk && gps.altitude.isValid() && gps.altitude.age() <= GPS_MAX_AGE_MS;
  bool speedOk = gpsOk && gps.speed.isValid() && gps.speed.age() <= GPS_MAX_AGE_MS;
  putI16(payload + 8, altOk ? (int16_t)constrain(lround(gps.altitude.meters() * 10.0), -32768L, 32767L) : 0);
  putI16(payload + 10, speedOk ? (int16_t)constrain(lround(gps.speed.kmph() * 100.0), 0L, 32767L) : 0);
  payload[12] = gps.satellites.isValid() && gps.satellites.age() <= GPS_MAX_AGE_MS
                  ? (uint8_t)min(gps.satellites.value(), 255UL) : 0;
  for (int i = 0; i < 3; ++i) {
    int32_t mg = lroundf(accPeak[i] * 1000.0f);
    putI16(payload + 13 + 2 * i, (int16_t)constrain(mg, -32768L, 32767L));
  }
  payload[19] = PAYLOAD_FORMAT_V1_FLAG | (gpsOk ? 1 : 0) | (altOk ? 2 : 0) |
                (speedOk ? 4 : 0) | (accAlert ? 8 : 0);
  Serial.printf("ACC: referencia_mV=%.1f,%.1f,%.1f leitura_mV=%u,%u,%u picos_mg=%d,%d,%d alerta=%d\n",
                accZero[0], accZero[1], accZero[2],
                (unsigned)accLastMv[0], (unsigned)accLastMv[1], (unsigned)accLastMv[2],
                (int16_t)constrain(lroundf(accPeak[0] * 1000.0f), -32768L, 32767L),
                (int16_t)constrain(lroundf(accPeak[1] * 1000.0f), -32768L, 32767L),
                (int16_t)constrain(lroundf(accPeak[2] * 1000.0f), -32768L, 32767L),
                accAlert ? 1 : 0);

  // Marca a tentativa antes de transmitir para evitar repeticoes rapidas.
  lastUplinkMs = millis();
  ++uplinkAttempts;
  int16_t result = node.sendReceive(payload, sizeof(payload), 1);
  if (result < RADIOLIB_ERR_NONE) {
    showStatus("Erro no uplink", String(result));
  } else {
    ++uplinks;
    Serial.printf("Uplink #%lu: GPS=%s lat=%.6f lon=%.6f dX=%.3fg dY=%.3fg dZ=%.3fg alerta=%d\n",
      (unsigned long)uplinks, gpsOk ? "valido" : "sem fix", gpsOk ? gps.location.lat() : 0.0, gpsOk ? gps.location.lng() : 0.0,
      accPeak[0], accPeak[1], accPeak[2], accAlert ? 1 : 0);
    showStatus("Uplink enviado", String("Pacote #") + uplinks);
  }
  // Os picos pertencem a esta janela de medicao, mesmo se o envio falhar.
  for (int i = 0; i < 3; ++i) accPeak[i] = 0;
  accAlert = false;
}
