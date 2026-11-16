#include "display.h"
#include "config.h"
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
namespace {
Adafruit_SSD1306 oled(128,64,&Wire,-1);
bool ready=false;
}
namespace screen {
void begin() {
  Wire.begin(cfg::OLED_SDA,cfg::OLED_SCL);
  ready=oled.begin(SSD1306_SWITCHCAPVCC,0x3C);
  if (!ready) Serial.println("OLED indisponivel");
}
void show(const char* mode,const char* detail) {
  if (!ready) return;
  oled.clearDisplay(); oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1); oled.setCursor(0,0);
  oled.println("LoRa Guardian"); oled.println();
  oled.println(mode); oled.println(detail);
  oled.display();
}
}
