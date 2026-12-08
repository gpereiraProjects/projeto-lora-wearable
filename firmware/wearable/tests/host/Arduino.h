#pragma once
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
using std::min;
using std::max;
inline uint32_t relogioTeste = 0;
inline uint32_t millis() { return relogioTeste; }
inline void delayMicroseconds(uint32_t us) { relogioTeste += (us + 999) / 1000; }
inline void (*passoMicrosTeste)() = nullptr;
inline uint32_t micros() { if (passoMicrosTeste) passoMicrosTeste(); return relogioTeste * 1000; }
inline int saidasTeste[40] = {};
inline unsigned escritasGpioTeste = 0;
inline void pinMode(int, int) {}
inline void digitalWrite(int pino, int valor) { saidasTeste[pino] = valor; ++escritasGpioTeste; }
inline int digitalRead(int pino) { return saidasTeste[pino]; }
inline void analogSetPinAttenuation(int, int) {}
inline uint16_t analogRead(int) { return 2000; }
inline uint16_t milivoltsTeste[40] = {};
inline uint16_t analogReadMilliVolts(int pino) { return milivoltsTeste[pino]; }
constexpr int HIGH = 1, LOW = 0, OUTPUT = 1, INPUT_PULLUP = 2, ADC_11db = 3;
inline void (*linhaSerieTeste)(const char*) = nullptr;
struct SerialTeste {
  void begin(unsigned) {}
  void println(const char* linha) { if (linhaSerieTeste) linhaSerieTeste(linha); }
  template<class... T> void printf(const char*, T...) {}
  int available() { return 0; }
  int read() { return -1; }
};
inline SerialTeste Serial;
inline void analogReadResolution(int) {}
inline void delay(uint32_t) {}

#include <cstring>
#include <climits>
#include <cstdlib>
#include <deque>
#define PROGMEM
constexpr int SERIAL_8N1 = 0;
inline bool falharBufferUartTeste = false;
inline void (*bloqueioUartTeste)() = nullptr;
inline std::deque<uint8_t> bytesUartTeste;
class HardwareSerial {
  bool iniciada = false;
public:
  HardwareSerial(int) {}
  size_t setRxBufferSize(size_t n) { return falharBufferUartTeste ? 0 : n; }
  void setTimeout(uint32_t) {}
  void begin(uint32_t, int, int, int) { iniciada = true; }
  explicit operator bool() const { return iniciada; }
  void end() { iniciada = false; }
  int available() { return (int)bytesUartTeste.size(); }
  size_t read(uint8_t* b, size_t n) {
    size_t i = 0; while (i < n && !bytesUartTeste.empty()) {
      b[i++] = bytesUartTeste.front(); bytesUartTeste.pop_front();
    } return i;
  }
  size_t readBytes(uint8_t* b, size_t n) {
    if (bytesUartTeste.empty() && bloqueioUartTeste) bloqueioUartTeste();
    return read(b, n);
  }
};

using byte = uint8_t;
constexpr double TWO_PI = 6.2831853071795864769;
inline double radians(double d) { return d * TWO_PI / 360.0; }
inline double degrees(double r) { return r * 360.0 / TWO_PI; }
template<class T> inline T sq(T v) { return v * v; }
