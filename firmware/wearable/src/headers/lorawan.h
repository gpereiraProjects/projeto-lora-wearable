#pragma once

#include "types.h"

namespace lorawan {

/**
 * @brief Cria filas de prioridade e inicia a tarefa de rádio/OTAA.
 * @param diagnosticoUplink Ativa o registo do payload antes de o enviar.
 * @return true se filas e tarefa foram criadas; false em falha.
 * @details A tarefa inicializa SX1276, valida persistência RadioLib e processa eventos.
 * @note Chamado por eventos::iniciar(); não afirma que o join ou uplink foi recebido na TTN.
 */
bool iniciar(bool diagnosticoUplink = false);

/**
 * @brief Enfileira um evento na fila correspondente à sua classe/prioridade.
 * @param evento Evento a copiar para a fila; heartbeat substitui o anterior.
 * @return true se aceite pela fila; false se fila ainda não existe ou está cheia.
 * @details SOS/alarme, cancelamento e sinal periódico têm filas separadas processadas
 * por prioridade.
 * @note Usada pelo gestor de eventos e pelo retry local.
 */
bool enfileirar(const Evento& evento);

/** Solicita Class C durante emergência e Class A no estado normal. */
void definirEmergencia(bool ativa);

/**
 * @brief Consulta se há uma sessão LoRaWAN estabelecida neste arranque.
 * @param nenhum.
 * @return true após sessão criada; false antes disso.
 * @details Lê a flag partilhada atualizada pela tarefa de rádio.
 * @note Usada pelo diagnóstico serial; não prova que houve comunicação neste arranque.
 */
bool ligadoARede();

/**
 * @brief Consulta se um uplink confirmado recebeu ACK da rede neste arranque.
 * @param nenhum.
 * @return true apenas depois de a rede confirmar a receção do teste de comunicação.
 * @details O ACK confirma a sonda enviada após o join OTAA.
 * @note Usada pela verificação inicial do OLED.
 */
bool comunicacaoConfirmada();

/**
 * @brief Consulta o último erro local da camada RadioLib/LoRaWAN.
 * @param nenhum.
 * @return Código de erro guardado; zero quando o estado está sem erro.
 * @details Não consulta diretamente a TTN nem o gateway.
 * @note Usada pelo diagnóstico serial.
 */
int16_t ultimoErro();

/**
 * @brief Consulta o contador de uplinks aceites localmente.
 * @param nenhum.
 * @return Total acumulado desde o arranque.
 * @details Incrementa após sendReceive() não indicar falha; não representa confirmação
 * de receção no servidor de rede.
 * @note Disponível para diagnóstico/código de interface.
 */
uint32_t totalEnviados();

struct EstatisticasFilas {
  uint32_t recusasEmergencia;
  uint32_t recusasConfirmacao;
  uint32_t recusasCancelamento;
  uint32_t heartbeatsSubstituidos;
};
/** Recusas nao sao perdas: entregas criticas ficam na outbox NVS do proprietario. */
EstatisticasFilas obterEstatisticasFilas();

/** Menor margem livre observada na stack, em bytes; zero se nao iniciada. */
uint32_t margemPilha();

}  // namespace lorawan
