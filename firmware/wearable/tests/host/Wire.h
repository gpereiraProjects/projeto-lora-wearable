#pragma once
#include <cstdint>
#include <cstddef>
struct TwoWire {
  bool falhar = false;
  unsigned transacoes = 0;
  void begin(int = 0, int = 0) {}
  void setTimeOut(unsigned) {}
  void setClock(unsigned) {}
  void beginTransmission(unsigned) {}
  size_t write(uint8_t) { return 1; }
  size_t write(const uint8_t*, size_t n) { return n; }
  int endTransmission() { ++transacoes; return falhar ? 4 : 0; }
};
inline TwoWire Wire;
