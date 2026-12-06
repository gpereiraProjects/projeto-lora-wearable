#pragma once
#include "config.h"
#include <algorithm>
#include <cstdint>

namespace politicaRede {
inline uint32_t backoffJoin(uint8_t falhas, uint32_t aleatorio) {
  const uint32_t base = std::min(configuracao::REPETIR_ADESAO_MS << std::min(falhas, uint8_t(5)),
                                 configuracao::REPETIR_ADESAO_MAX_MS);
  return std::min(base - base / 10 + aleatorio % (base / 5 + 1), configuracao::REPETIR_ADESAO_MAX_MS);
}
inline uint32_t backoffEnvio(uint8_t falhas) {
  return std::min(configuracao::REPETIR_ENVIO_MS << std::min(falhas, uint8_t(5)), uint32_t(1800000));
}
inline uint32_t intervaloAirtime(uint32_t toaMs) {
  // Intervalo entre inicios de TX; arredondar sempre para cima.
  return (uint32_t)(((uint64_t)toaMs * 3600000 + configuracao::AIRTIME_PERFIL_MS_HORA - 1) /
                    configuracao::AIRTIME_PERFIL_MS_HORA) + 2;
}
struct Orcamento {
  int64_t proximoUs = 0;
  uint32_t restante(int64_t agoraUs) const {
    return agoraUs >= proximoUs ? 0 : (uint32_t)((proximoUs - agoraUs + 999) / 1000);
  }
  void reservar(int64_t agoraUs, uint32_t intervaloMs) { proximoUs = agoraUs + (int64_t)intervaloMs * 1000; }
};
}
