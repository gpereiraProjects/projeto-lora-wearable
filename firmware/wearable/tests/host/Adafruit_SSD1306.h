#pragma once
#include "Arduino.h"
#include "Wire.h"
constexpr int SSD1306_WHITE = 1, SSD1306_BLACK = 0;
constexpr int SSD1306_SWITCHCAPVCC = 2, SSD1306_SETCONTRAST = 0x81;
struct Adafruit_SSD1306 {
  uint8_t buffer[1024] = {};
  Adafruit_SSD1306(int, int, TwoWire*, int) {}
  bool begin(int, int) { return true; }
  uint8_t* getBuffer() { return buffer; }
  void cp437(bool) {}
  void setTextSize(int) {}
  void setCursor(int, int) {}
  void setTextColor(int) {}
  void print(const char*) {}
  void clearDisplay() {}
  void ssd1306_command(int) {}
  void getTextBounds(const char*, int, int, int16_t* x, int16_t* y, uint16_t* w, uint16_t* h) {
    *x = *y = 0; *w = 10; *h = 8;
  }
  template<class... T> void drawLine(T...) {}
  template<class... T> void drawCircle(T...) {}
  template<class... T> void fillCircle(T...) {}
  template<class... T> void fillRect(T...) {}
  template<class... T> void drawBitmap(T...) {}
};
