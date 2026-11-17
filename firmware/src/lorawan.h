#pragma once

#include "types.h"

namespace lorawan {

// Cria as filas e inicia a tarefa de rádio e OTAA.
bool iniciar();

// Coloca um evento na fila correspondente à sua prioridade.
bool enfileirar(const Evento& evento);

// Indica se a sessão LoRaWAN está ativa.
bool ligadoARede();

// Devolve o último código de erro local do rádio ou da rede.
int16_t ultimoErro();

// Devolve o número de uplinks aceites localmente pelo rádio.
uint32_t totalEnviados();

}  // namespace lorawan
