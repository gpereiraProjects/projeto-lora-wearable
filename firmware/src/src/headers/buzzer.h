#pragma once

#include <Arduino.h>

namespace avisador {

// Configura o GPIO e deixa o buzzer desligado.
void iniciar();

// Inicia os toques curtos durante a janela de cancelamento.
void avisarSuspeita(uint32_t agora);

// Inicia SOS em Morse, seguido dos toques periódicos de emergência.
void avisarEmergencia(uint32_t agora);

// Silencia o buzzer e limpa o padrão ativo.
void silenciar();

// Avança o padrão sonoro sem bloquear as restantes tarefas.
void atualizar(uint32_t agora);

}  // namespace avisador
