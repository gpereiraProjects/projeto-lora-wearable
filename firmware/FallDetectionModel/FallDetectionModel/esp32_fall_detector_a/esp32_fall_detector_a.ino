// Deteção de quedas no ESP32 (TTGO com OLED) + ADXL335 analógico
//
// Pasta do sketch (o nome da pasta tem de ser igual ao do .ino):
//   esp32_fall_detector/
//     esp32_fall_detector.ino
//     fall_features.h
//     fall_model.h          <- gerado com: python export_model.py
//
// Bibliotecas (Gestor de Bibliotecas): "Adafruit SSD1306" e "Adafruit GFX Library"
//
// Ligações do ADXL335: VCC->3V3, GND->GND, X->GPIO36, Y->GPIO34, Z->GPIO39
// (NAO uses o GPIO4 no TTGO LoRa32 V1: é o SDA do OLED)

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "fall_features.h"
#include "fall_model.h"

// ---------------- OLED ----------------
// TTGO LoRa32 V1:        SDA=4,  SCL=15, RST=16
// TTGO LoRa32 V2.1 / T3: SDA=21, SCL=22, RST=-1
#define OLED_SDA 21
#define OLED_SCL 22
#define OLED_RST -1
#define OLED_ADDR 0x3C

Adafruit_SSD1306 display(128, 64, &Wire, OLED_RST);

// ---------------- Sensor ----------------
const int PIN_X = 36, PIN_Y = 34, PIN_Z = 39;
// USA OS MESMOS valores de calibração que usaste no esp32_adxl335_analog.ino
// quando recolheste os dados de treino!
float ZERO_MV[3]       = {1650.0f, 1650.0f, 1650.0f};
float SENS_MV_PER_G[3] = { 330.0f,  330.0f,  330.0f};
const int OVERSAMPLE = 4;

// ---------------- Deteção ----------------
const float PROB_THRESHOLD = 0.8f;         // probabilidade mínima para alarmar
const uint32_t ALERT_MS = 5000;            // tempo da mensagem no ecrã
const uint32_t PERIOD_US = 1000000 / FS;   // 100 Hz
const int EVAL_STEP = FS / 4;              // avalia 4x por segundo

float ring[WIN][3];                        // buffer circular
float win[WIN][3];                         // janela ordenada (cópia)
int head = 0, filled = 0, sinceEval = 0;
uint32_t nextTick;
bool alertActive = false;
uint32_t alertUntil = 0;

float readMv(int pin) {
  uint32_t s = 0;
  for (int i = 0; i < OVERSAMPLE; i++) s += analogReadMilliVolts(pin);
  return s / (float)OVERSAMPLE;
}

// Se usares outro sensor (ex.: ADXL345), só tens de mudar esta função
void readAccel(float &ax, float &ay, float &az) {
  ax = (readMv(PIN_X) - ZERO_MV[0]) / SENS_MV_PER_G[0];
  ay = (readMv(PIN_Y) - ZERO_MV[1]) / SENS_MV_PER_G[1];
  az = (readMv(PIN_Z) - ZERO_MV[2]) / SENS_MV_PER_G[2];
}

void showIdle() {
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("Detetor de quedas");
  display.setCursor(0, 20);
  display.println("A monitorizar...");
  display.display();
}

void showFall(float prob) {
  display.clearDisplay();
  display.fillRect(0, 0, 128, 64, SSD1306_WHITE);   // fundo branco, texto preto
  display.setTextColor(SSD1306_BLACK);
  display.setTextSize(2);
  display.setCursor(34, 8);
  display.print("QUEDA");
  display.setCursor(16, 28);
  display.print("DETETADA");
  display.setTextSize(1);
  display.setCursor(4, 52);
  display.printf("confianca: %.0f%%", prob * 100);
  display.display();
}

void setup() {
  Serial.begin(115200);

  if (OLED_RST >= 0) {                  // reset manual do OLED
    pinMode(OLED_RST, OUTPUT);
    digitalWrite(OLED_RST, LOW);
    delay(20);
    digitalWrite(OLED_RST, HIGH);
  }
  Wire.begin(OLED_SDA, OLED_SCL);
  if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println("OLED nao encontrado (verifica pinos / endereco)");
  }
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("A iniciar...");
  display.display();

  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);
  pinMode(PIN_X, INPUT);
  pinMode(PIN_Y, INPUT);
  pinMode(PIN_Z, INPUT);

  delay(1000);
  showIdle();
  nextTick = micros();
}

void loop() {
  // fim do alerta -> volta ao ecrã normal (sem bloquear a amostragem)
  if (alertActive && (int32_t)(millis() - alertUntil) >= 0) {
    alertActive = false;
    showIdle();
  }

  if ((int32_t)(micros() - nextTick) < 0) return;
  nextTick += PERIOD_US;

  // 1) nova amostra para o buffer circular
  float ax, ay, az;
  readAccel(ax, ay, az);
  ring[head][0] = ax; ring[head][1] = ay; ring[head][2] = az;
  head = (head + 1) % WIN;
  if (filled < WIN) filled++;

  // 2) avaliar de 0,25 em 0,25 s quando o buffer está cheio
  if (filled < WIN || ++sinceEval < EVAL_STEP) return;
  sinceEval = 0;

  // janela ordenada: a amostra mais antiga está em 'head'
  float maxMag = 0;
  for (int i = 0; i < WIN; i++) {
    const float *s = ring[(head + i) % WIN];
    win[i][0] = s[0]; win[i][1] = s[1]; win[i][2] = s[2];
    float m = sqrtf(s[0] * s[0] + s[1] * s[1] + s[2] * s[2]);
    if (m > maxMag) maxMag = m;
  }

  // pré-filtro: só corre o modelo se houver um impacto
  if (maxMag < FALL_PEAK_G) return;

  float feat[N_FEATURES];
  computeFeatures(win, feat);
  float prob = fallPredict(feat);
  Serial.printf("pico=%.2f g  prob=%.2f\n", maxMag, prob);

  if (prob >= PROB_THRESHOLD && !alertActive) {
    alertActive = true;
    alertUntil = millis() + ALERT_MS;
    Serial.println("*** QUEDA DETETADA ***");
    showFall(prob);
  }
}
