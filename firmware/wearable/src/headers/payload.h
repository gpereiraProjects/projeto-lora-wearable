#pragma once

#include "types.h"

namespace cargaUtil {

constexpr size_t COMPRIMENTO = 24;

/**
 * @brief Codifica um evento em 24 bytes no protocolo versionado FPort 3.
 * @param evento Estrutura com tipo, causa e dados de sensor/GPS.
 * @param saida Buffer de destino de pelo menos COMPRIMENTO bytes.
 * @return nenhum; escreve no buffer fornecido.
 * @details Define flags de validade, ordem big-endian e escala de coordenadas conforme
 * o formatter TTN correspondente.
 * @note Chamado pela tarefa LoRaWAN antes de cada tentativa de uplink.
 */
void codificar(const Evento& evento, uint8_t saida[COMPRIMENTO]);

}  // namespace cargaUtil
