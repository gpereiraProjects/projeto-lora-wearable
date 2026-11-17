#pragma once

#include "types.h"

namespace sensorGps {

// Inicia a UART e a tarefa que descodifica frases NMEA.
bool iniciar();

// Devolve a última posição, hora e contadores NMEA conhecidos.
LeituraGps obterLeitura();

}  // namespace sensorGps
