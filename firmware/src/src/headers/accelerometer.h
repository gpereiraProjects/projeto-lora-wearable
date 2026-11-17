#pragma once

#include "types.h"

namespace acelerometro {

// Configura os três canais ADC e inicia a tarefa de amostragem.
bool iniciar();

// Devolve a última leitura e os contadores de diagnóstico.
LeituraAcelerometro obterLeitura();

// Consome a indicação pendente de queda confirmada pelo algoritmo.
bool consumirQueda();

}  // namespace acelerometro
