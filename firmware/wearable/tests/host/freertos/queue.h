#pragma once
#include "FreeRTOS.h"
#include <cstring>
#include <deque>
#include <vector>
struct StaticQueue_t {
  size_t capacidade = 0, tamanho = 0;
  std::deque<std::vector<uint8_t>> dados;
};
using QueueHandle_t = StaticQueue_t*;
inline void (*passoReceberFilaTeste)(QueueHandle_t, uint32_t) = nullptr;
inline QueueHandle_t xQueueCreate(size_t capacidade, size_t tamanho) {
  auto* fila = new StaticQueue_t;
  fila->capacidade = capacidade; fila->tamanho = tamanho; return fila;
}
inline size_t uxQueueMessagesWaiting(QueueHandle_t fila) { return fila->dados.size(); }
inline QueueHandle_t xQueueCreateStatic(size_t capacidade, size_t tamanho, uint8_t*, StaticQueue_t* fila) {
  fila->capacidade = capacidade; fila->tamanho = tamanho; fila->dados.clear(); return fila;
}
inline int xQueueSend(QueueHandle_t fila, const void* dado, uint32_t) {
  if (fila->dados.size() >= fila->capacidade) return pdFALSE;
  const auto* inicio = (const uint8_t*)dado;
  fila->dados.emplace_back(inicio, inicio + fila->tamanho); return pdPASS;
}
inline int xQueueReceive(QueueHandle_t fila, void* dado, uint32_t espera) {
  if (passoReceberFilaTeste) passoReceberFilaTeste(fila, espera);
  if (fila->dados.empty()) return pdFALSE;
  std::memcpy(dado, fila->dados.front().data(), fila->tamanho); fila->dados.pop_front(); return pdTRUE;
}
inline int xQueueOverwrite(QueueHandle_t fila, const void* dado) {
  assert(fila->capacidade == 1); fila->dados.clear(); return xQueueSend(fila, dado, 0);
}

inline void vQueueDelete(QueueHandle_t fila) { delete fila; }
