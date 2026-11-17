#include "../headers/display.h"

#include "../headers/config.h"

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Wire.h>

namespace {

Adafruit_SSD1306 oled(128, 64, &Wire, -1);
bool disponivel = false;

}  // namespace

namespace ecra {

// Inicializa o barramento I2C e verifica a presença do OLED.
void iniciar() {
  Wire.begin(configuracao::PINO_OLED_SDA, configuracao::PINO_OLED_SCL);
  disponivel = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  if (!disponivel) {
    Serial.println("OLED indisponivel");
  }
}

// Substitui o conteúdo do ecrã pelo estado e diagnóstico atuais.
void mostrar(const char* modo, const char* detalhes) {
  if (!disponivel) {
    return;
  }

  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);
  oled.setCursor(0, 0);
  oled.println("LoRa Guardian");
  oled.println();
  oled.println(modo);
  oled.println(detalhes);
  oled.display();
}

}  // namespace ecra
