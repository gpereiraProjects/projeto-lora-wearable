#pragma once

#include "types.h"

namespace ecg {

/**
 * @brief Inicializa mutex, tarefa e temporizador periódico de amostragem ECG.
 * @param nenhum.
 * @return true se recursos foram criados e temporizador iniciado; false em falha.
 * @details Prepara ADC e executa processamento em tarefa FreeRTOS, com período definido
 * pela configuração do firmware.
 * @note Chamado por eventos::iniciar().
 */
bool iniciar();

/**
 * @brief Copia a última leitura ECG publicada.
 * @param nenhum.
 * @return LeituraEcg com qualidade, BPM, referência e contadores.
 * @details Obtém a estrutura sob mutex, devolvendo valores iniciais se não inicializado.
 * @note Usada pelo OLED, Serial, gestor LoRaWAN e gestor de eventos.
 */
LeituraEcg obterLeitura();

/**
 * @brief Consome uma notificação de alteração cardíaca detetada.
 * @param nenhum.
 * @return true uma vez por notificação pendente; false se não houver ocorrência.
 * @details Lê e limpa a flag sob mutex para que o gestor de eventos não duplique o evento.
 * @note Chamada por eventos::atualizar().
 */
bool consumirAlteracaoCardiaca();

/**
 * @brief Consulta a média BPM acumulada desde a última limpeza.
 * @param nenhum.
 * @return Média inteira em bpm; zero se não existirem amostras válidas.
 * @details Calcula soma/contagem sob mutex sem limpar os acumuladores.
 * @note Utilizada para preencher o campo BPM de eventos LoRaWAN.
 */
uint8_t mediaBpm();

/**
 * @brief Reinicia acumuladores usados para a média BPM do próximo envio.
 * @param nenhum.
 * @return nenhum.
 * @details Zera soma e contagem sob mutex, sem alterar o estado instantâneo do ECG.
 * @note Chamada após aceitação local de uplink pelo rádio, que não confirma receção TTN.
 */
void limparMediaBpm();

/** Menor margem livre observada na stack, em bytes; zero se nao iniciada. */
uint32_t margemPilha();

}  // namespace ecg
