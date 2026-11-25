#pragma once

#include <Arduino.h>

namespace botao {

/**
 * @brief Configura o botão ativo em LOW com pull-up interno.
 * @param nenhum.
 * @return nenhum.
 * @details Inicializa estado estável/bruto, temporizadores e flag de SOS.
 * @note Chamado por eventos::iniciar(); ligação física entre GPIO e GND.
 */
void iniciar();

/**
 * @brief Atualiza a leitura do botão e o filtro antirressalto.
 * @param agora Instante monotónico atual em milissegundos.
 * @return nenhum.
 * @details Aceita uma transição apenas depois de ANTIRRESSALTO_BOTAO_MS estável e marca
 * nova pressão como pedido SOS.
 * @note Chamada a cada ciclo por eventos::atualizar().
 */
void atualizar(uint32_t agora);

/**
 * @brief Consome o sinal SOS pendente produzido por uma transição para premido.
 * @param nenhum.
 * @return true se havia pedido; false caso contrário.
 * @details Limpa a flag depois da leitura para entregar cada clique uma única vez.
 * @note Chamada por eventos::atualizar().
 */
bool consumirSos();

/**
 * @brief Valida o instante em que começou a pressão de cancelamento.
 * @param inicio Início da suspeita em ms monotónicos.
 * @param limite Fim exclusivo da janela em ms monotónicos.
 * @return true se a pressão começou no intervalo e continua mantida.
 * @details Usa o instante guardado na transição de botão, não o instante da consulta.
 * @note Usada por eventos::atualizar() para impedir início tardio do cancelamento.
 */
bool cancelamentoIniciadoNaJanela(uint32_t inicio, uint32_t limite);

/**
 * @brief Verifica se a pressão contínua atingiu a duração de cancelamento.
 * @param agora Instante monotónico atual em milissegundos.
 * @return true se continua premido há pelo menos PRESSAO_CANCELAMENTO_MS.
 * @details Compara o instante inicial guardado com agora; soltar antes invalida a condição.
 * @note Usada junto com cancelamentoIniciadoNaJanela() em eventos::atualizar().
 */
bool cancelamentoConcluido(uint32_t agora);

/**
 * @brief Consulta o nível estável do botão após antirressalto.
 * @param nenhum.
 * @return true premido; false solto.
 * @details Devolve o último estado confirmado por atualizar().
 * @note Usada nas verificações de pressão longa de cancelamento.
 */
bool premido();

}  // namespace botao
