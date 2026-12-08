// ESP32 + ADXL335 (saídas analógicas) -> envia "ax,ay,az" (em g) a 100 Hz por serial
// Ligações: VCC->3V3, GND->GND, X->GPIO36, Y->GPIO34, Z->GPIO39  (todos ADC1)
//
// CALIBRAÇÃO (recomendado, melhora muito a precisão):
//  1. Descomenta a linha  #define CALIBRATE
//  2. Carrega o sketch e abre o monitor série (115200).
//  3. Para cada eixo, põe-no a apontar para cima (+1 g) e anota os mV; depois a apontar
//     para baixo (-1 g) e anota os mV.
//  4. ZERO_MV = (mV_cima + mV_baixo) / 2      SENS_MV_PER_G = (mV_cima - mV_baixo) / 2
//  5. Põe os valores nos arrays abaixo, volta a comentar CALIBRATE e carrega de novo.

// #define CALIBRATE

const int PIN_X = 4;
const int PIN_Y = 34;
const int PIN_Z = 39;

// Valores nominais do ADXL335 a 3,3 V (substitui pelos teus após calibrar)
float ZERO_MV[3]       = {1650.0f, 1650.0f, 1650.0f};
float SENS_MV_PER_G[3] = { 330.0f,  330.0f,  330.0f};

const uint32_t PERIOD_US = 10000;  // 100 Hz
const int OVERSAMPLE = 4;          // média de leituras para reduzir ruído do ADC

uint32_t nextTick;

float readMv(int pin) {
  uint32_t sum = 0;
  for (int i = 0; i < OVERSAMPLE; i++) sum += analogReadMilliVolts(pin);
  return sum / (float)OVERSAMPLE;
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);  // até ~3,1 V
  pinMode(PIN_X, INPUT);
  pinMode(PIN_Y, INPUT);
  pinMode(PIN_Z, INPUT);
  nextTick = micros();
}

void loop() {
#ifdef CALIBRATE
  // Média de 50 leituras a cada ~0,5 s
  float sx = 0, sy = 0, sz = 0;
  for (int i = 0; i < 50; i++) {
    sx += readMv(PIN_X); sy += readMv(PIN_Y); sz += readMv(PIN_Z);
    delay(10);
  }
  Serial.printf("X=%.0f mV  Y=%.0f mV  Z=%.0f mV\n", sx / 50, sy / 50, sz / 50);
#else
  if ((int32_t)(micros() - nextTick) < 0) return;
  nextTick += PERIOD_US;

  float ax = (readMv(PIN_X) - ZERO_MV[0]) / SENS_MV_PER_G[0];
  float ay = (readMv(PIN_Y) - ZERO_MV[1]) / SENS_MV_PER_G[1];
  float az = (readMv(PIN_Z) - ZERO_MV[2]) / SENS_MV_PER_G[2];

  Serial.printf("%.4f,%.4f,%.4f\n", ax, ay, az);
#endif
}