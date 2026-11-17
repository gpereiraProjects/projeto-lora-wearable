#pragma once

#include "types.h"

namespace ecg {

// Configura o ADC e inicia a amostragem periódica do sinal ECG.
bool iniciar();

// Devolve BPM, qualidade do sinal e contadores de diagnóstico.
LeituraEcg obterLeitura();

// Consome uma alteração cardíaca pendente.
bool consumirAlteracaoCardiaca();

// Calcula a média BPM acumulada desde o último envio local bem-sucedido.
uint8_t mediaBpm();

// Reinicia a média após o rádio aceitar localmente um uplink.
void limparMediaBpm();

}  // namespace ecg
