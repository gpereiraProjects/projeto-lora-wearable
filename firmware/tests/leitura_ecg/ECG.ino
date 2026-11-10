#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define ECG_PIN 34
#define OLED_SDA 21
#define OLED_SCL 22
#define OLED_ADDR 0x3C

Adafruit_SSD1306 oled(128, 64, &Wire, -1);

const uint32_t PERIODO_US = 5000; // 200 Hz
uint32_t proximaAmostra = 0;
uint32_t ultimoOLED = 0;
uint32_t ultimoSerial = 0;

// Sinal
int adc = 0;
float baseline = 0;
float filtrado = 0;
float amplitude = 0;
bool inicializado = false;
bool armado = true;
bool sinalOK = false;

// Estatisticas por segundo
int minimo = 4095;
int maximo = 0;
int zeros = 0;
int amostras = 0;
uint32_t ultimaJanela = 0;
uint32_t sinalValidoDesde = 0;

// BPM e media movel
const int N = 5;
int valores[N] = {0};
int indice = 0;
int quantidade = 0;
long soma = 0;

int bpmBruto = 0;
float bpmMedio = 0;

uint32_t ultimoPico = 0;

void limparBPM() {
  soma = 0;
  indice = 0;
  quantidade = 0;
  bpmBruto = 0;
  bpmMedio = 0;
  ultimoPico = 0;

  for (int i = 0; i < N; i++) {
    valores[i] = 0;
  }
}

void adicionarBPM(int bpm) {
  if (bpm < 40 || bpm > 180) return;

  soma -= valores[indice];
  valores[indice] = bpm;
  soma += bpm;

  indice = (indice + 1) % N;

  if (quantidade < N) quantidade++;

  bpmBruto = bpm;
  bpmMedio = (float)soma / quantidade;
}

void processarAmostra(uint32_t tempoUs) {
  adc = analogRead(ECG_PIN);

  minimo = min(minimo, adc);
  maximo = max(maximo, adc);
  amostras++;

  if (adc < 20) zeros++;

  // Nunca usar amostras junto de zero
  // para detetar um batimento.
  if (adc < 20 || adc > 4000) {
    armado = false;
    return;
  }

  if (!sinalOK) return;

  if (!inicializado) {
    baseline = adc;
    filtrado = 0;
    amplitude = 0;
    inicializado = true;
    armado = true;
    return;
  }

  // Remocao de DC
  baseline += 0.005f * (adc - baseline);
  float ac = adc - baseline;

  // Suavizacao
  filtrado += 0.18f * (ac - filtrado);

  // Envelope para limiar adaptativo
  amplitude += 0.01f *
               (fabsf(filtrado) - amplitude);

  float limiar = max(18.0f, amplitude * 2.0f);

  if (filtrado < limiar * 0.4f) {
    armado = true;
  }

  uint32_t agoraMs = tempoUs / 1000UL;

  if (armado && filtrado > limiar) {
    armado = false;

    // Primeiro pico: apenas referencia
    if (ultimoPico == 0) {
      ultimoPico = agoraMs;
      return;
    }

    uint32_t rr = agoraMs - ultimoPico;

    // Periodo refratario
    if (rr < 300) return;

    ultimoPico = agoraMs;

    // Apenas intervalos experimentais
    // de 400 a 1500 ms
    if (rr >= 400 && rr <= 1500) {
      int bpm = 60000UL / rr;
      adicionarBPM(bpm);
    }
  }

  // Descartar BPM antigo
  if (ultimoPico != 0 &&
      agoraMs - ultimoPico > 2500) {
    limparBPM();
  }
}

void verificarSinal() {
  if (millis() - ultimaJanela < 1000) return;

  ultimaJanela = millis();

  int intervalo = maximo - minimo;

  // Criterios basicos de entrada.
  // Nao certificam que existe ECG real.
  bool aceitavel =
    amostras >= 150 &&
    zeros <= 2 &&
    intervalo >= 30 &&
    intervalo <= 2000;

  if (!aceitavel) {
    sinalOK = false;
    sinalValidoDesde = 0;
    inicializado = false;
    limparBPM();
  } else {
    if (sinalValidoDesde == 0) {
      sinalValidoDesde = millis();
    }

    // Exigir 2 segundos estaveis
    sinalOK =
      millis() - sinalValidoDesde >= 2000;
  }

  minimo = 4095;
  maximo = 0;
  zeros = 0;
  amostras = 0;
}

void atualizarOLED() {
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);

  oled.setTextSize(1);
  oled.setCursor(0, 0);
  oled.println("ECG MONITOR - ESP32");
  oled.drawLine(0, 12, 127, 12, SSD1306_WHITE);

  oled.setCursor(0, 17);
  oled.print("BPM MEDIO");

  oled.setTextSize(2);
  oled.setCursor(0, 30);

  if (sinalOK && quantidade > 0) {
    oled.print(bpmMedio, 0);
  } else {
    oled.print("--");
  }

  oled.setTextSize(1);
  oled.setCursor(0, 52);

  if (!sinalOK) {
    oled.print("Sinal invalido");
  } else if (quantidade == 0) {
    oled.print("A detetar...");
  } else {
    oled.print("Atual: ");
    oled.print(bpmBruto);
    oled.print(" BPM");
  }

  oled.display();
}

void setup() {
  Serial.begin(115200);

  analogReadResolution(12);
  analogSetPinAttenuation(ECG_PIN, ADC_11db);

  Wire.begin(OLED_SDA, OLED_SCL);

  if (!oled.begin(SSD1306_SWITCHCAPVCC,
                  OLED_ADDR)) {
    Serial.println("Erro OLED");
    while (true) delay(1000);
  }

  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 20);
  oled.println("Monitor ECG");
  oled.println("A iniciar...");
  oled.display();

  proximaAmostra = micros();
  ultimaJanela = millis();
}

void loop() {
  uint32_t agora = micros();

  if ((int32_t)(agora - proximaAmostra) >= 0) {
    proximaAmostra += PERIODO_US;
    processarAmostra(agora);
  }

  verificarSinal();

  if (millis() - ultimoOLED >= 250) {
    ultimoOLED = millis();
    atualizarOLED();
  }

  if (millis() - ultimoSerial >= 200) {
    ultimoSerial = millis();

    Serial.print("BPM_bruto:");
    Serial.print(sinalOK ? bpmBruto : 0);

    Serial.print("\tBPM_medio:");
    Serial.print(sinalOK ? bpmMedio : 0, 1);

    Serial.print("\tADC:");
    Serial.println(adc);
  }
}
