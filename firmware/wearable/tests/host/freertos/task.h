#pragma once
#include "FreeRTOS.h"
#include <cstring>
using TaskHandle_t = void*;
inline TaskHandle_t tarefaAtualTeste = (void*)1;
inline TaskHandle_t xTaskGetCurrentTaskHandle() { return tarefaAtualTeste; }
inline TickType_t xTaskGetTickCount() { return 0; }
inline void (*passoDelayTeste)(uint32_t) = nullptr;
inline void vTaskDelay(uint32_t ms) { if (passoDelayTeste) passoDelayTeste(ms); }
inline unsigned tarefasEliminadasTeste = 0;
inline void vTaskDelete(void* tarefa) { if (!tarefa) throw "tarefa terminada"; ++tarefasEliminadasTeste; }
inline uint32_t uxTaskGetStackHighWaterMark(TaskHandle_t) { return 1024; }
inline void vTaskPrioritySet(TaskHandle_t, unsigned) {}
inline void (*passoPeriodoTeste)() = nullptr;
inline void (*passoNotificacaoTeste)() = nullptr;
inline void (*tarefaEcgTeste)(void*) = nullptr;
inline void (*tarefaAccTeste)(void*) = nullptr;
inline void (*tarefaMlTeste)(void*) = nullptr;
inline bool falharTarefaEstaticaTeste = false;
inline unsigned pilhaMlTeste = 0, prioridadeMlTeste = 0, coreMlTeste = 0;
inline TaskHandle_t xTaskCreateStaticPinnedToCore(void (*funcao)(void*), const char*, uint32_t bytes,
    void*, unsigned prioridade, StackType_t*, StaticTask_t*, int core) {
  if (falharTarefaEstaticaTeste) return nullptr;
  tarefaMlTeste = funcao; pilhaMlTeste = bytes; prioridadeMlTeste = prioridade; coreMlTeste = core;
  return (void*)4;
}
inline void vTaskDelayUntil(TickType_t*, TickType_t) { if (passoPeriodoTeste) passoPeriodoTeste(); }
inline int xTaskCreatePinnedToCore(void (*funcao)(void*), const char* nome, uint32_t, void*, int,
                                 TaskHandle_t* destino, int) {
  if (!std::strcmp(nome, "ECG")) tarefaEcgTeste = funcao;
  if (!std::strcmp(nome, "ADXL335")) tarefaAccTeste = funcao;
  if (destino) *destino = (void*)3;
  return pdPASS;
}
inline int xTaskNotifyGive(TaskHandle_t) { return pdPASS; }
inline void (*passoEsperaTeste)(uint32_t) = nullptr;
inline uint32_t notificacoesTeste = 1;
inline uint32_t ulTaskNotifyTake(int, uint32_t espera) {
  if (passoEsperaTeste) passoEsperaTeste(espera);
  if (passoNotificacaoTeste) passoNotificacaoTeste();
  return notificacoesTeste;
}
