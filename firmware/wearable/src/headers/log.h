#pragma once
#include <Arduino.h>
#include <cstdarg>
#include <cstdio>
#include <cstring>
// Formatar em memoria do chamador: Print::printf aloca heap acima de 63 caracteres.
inline void logSeguro(const char* formato, ...) {
  char linha[512];
  va_list argumentos;
  va_start(argumentos, formato);
  vsnprintf(linha, sizeof(linha), formato, argumentos);
  va_end(argumentos);
  size_t n = strlen(linha);
  if (n && linha[n - 1] == '\n') linha[n - 1] = '\0';
  Serial.println(linha);
}
