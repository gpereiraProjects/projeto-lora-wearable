#pragma once

#include <Arduino.h>

namespace avisador {

/**
 * @brief Configura a saída e começa com o buzzer desligado.
 * @param nenhum.
 * @return nenhum.
 * @details Define o GPIO23 do avisador eletromagnético ativo TMB12A05 da montagem
 * final como saída e força LOW.
 * @note Chamado por eventos::iniciar().
 */
void iniciar();

/**
 * @brief Inicia o padrão de toques de aviso de suspeita.
 * @param agora Origem temporal monotónica em ms.
 * @return nenhum.
 * @details Define modo Aviso e inicia a fase ligada; atualizar() gera a cadência.
 * @note Chamado ao entrar no estado Suspeita.
 */
void avisarSuspeita(uint32_t agora);

/**
 * @brief Inicia sequência SOS em Morse e depois alarme periódico.
 * @param agora Instante monotónico de início em ms.
 * @return nenhum.
 * @details Reinicia índice/duração de símbolo e ativa a saída imediatamente.
 * @note Chamado quando um SOS manual ou automático é ativado.
 */
void avisarEmergencia(uint32_t agora);

/**
 * @brief Cancela qualquer padrão e desliga a saída.
 * @param nenhum.
 * @return nenhum.
 * @details Define modo Desligado e escreve LOW no GPIO.
 * @note Usado no cancelamento e ao atingir o limite do alarme.
 */
void silenciar();

/**
 * @brief Avança a máquina temporal do padrão sonoro sem bloquear.
 * @param agora Instante monotónico atual em ms.
 * @return nenhum.
 * @details Alterna aviso, símbolos Morse e toque periódico; pode silenciar ao expirar o
 * limite máximo configurado.
 * @note Chamado em todos os ciclos por eventos::atualizar().
 */
void atualizar(uint32_t agora);

}  // namespace avisador
