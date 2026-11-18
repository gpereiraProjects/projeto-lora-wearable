#pragma once

#include <Arduino.h>

namespace eventos {

// Inicializa o botão, o buzzer, os sensores e a rede ao ligar a placa.
void iniciar();

// Processa botão, sensores, alarmes e criação de eventos.
void atualizar(uint32_t agora);

// Devolve a descrição do estado para apresentar no OLED.
const char* descricaoEstado();

}  // namespace eventos
