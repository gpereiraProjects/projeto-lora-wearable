#pragma once

#include <Arduino.h>

namespace ecra {

// Inicializa o OLED integrado pela interface I2C.
void iniciar();

// Mostra o estado do wearable e os detalhes de diagnóstico.
void mostrar(const char* modo, const char* detalhes);

}  // namespace ecra
