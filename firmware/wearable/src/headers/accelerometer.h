#pragma once

#include "types.h"

namespace acelerometro {

/**
 * @brief Inicializa a leitura do ADXL335 e lança a tarefa de amostragem.
 * @param nenhum.
 * @return true se o mutex e a tarefa foram criados; false em falha de criação.
 * @details Configura a atenuação dos GPIO X/Y/Z e inicia o ciclo de amostragem e deteção.
 * @note Chamado por eventos::iniciar().
 */
bool iniciar();

/** Pausa ou retoma a amostragem sem destruir a tarefa FreeRTOS. */
void definirAtivo(bool ativo);

/**
 * @brief Copia a última leitura do acelerómetro.
 * @param nenhum.
 * @return LeituraAcelerometro com magnitude, movimento, queda e contadores.
 * @details A implementação obtém a cópia sob mutex para evitar estado parcial.
 * @note Usada pelo gestor de eventos, OLED/diagnóstico e análise de estabilidade ECG.
 */
LeituraAcelerometro obterLeitura();

/**
 * @brief Consome uma ocorrência de queda confirmada.
 * @param nenhum.
 * @return true uma vez por queda; false se não existir indicação pendente.
 * @details Lê e limpa atomicamente a flag pendente sob o mutex do acelerómetro.
 * @note Usada por eventos::atualizar().
 */
bool consumirQueda();

/** Menor margem livre observada na stack, em bytes; zero se nao iniciada. */
uint32_t margemPilha();

}  // namespace acelerometro
