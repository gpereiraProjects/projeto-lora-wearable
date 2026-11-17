#pragma once

#include "types.h"

namespace cargaUtil {

constexpr size_t COMPRIMENTO = 24;

// Codifica um evento no formato binário versionado de FPort 3.
void codificar(const Evento& evento, uint8_t saida[COMPRIMENTO]);

}  // namespace cargaUtil
