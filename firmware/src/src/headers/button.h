#pragma once

#include <Arduino.h>

namespace botao {

// Configura a entrada do botão com pull-up interno.
void iniciar();

// Atualiza o antirressalto e reconhece as sequências de pressão.
void atualizar(uint32_t agora);

// Consome a sequência de clique e pressão que ativa o wearable.
bool consumirAtivacao();

// Consome um pedido de SOS produzido por uma nova pressão.
bool consumirSos();

// Indica se a pressão atual começou dentro da janela de cancelamento.
bool cancelamentoIniciadoNaJanela(uint32_t inicio, uint32_t limite);

// Indica se a pressão atual já completou o tempo de cancelamento.
bool cancelamentoConcluido(uint32_t agora);

// Devolve o estado estável da entrada após antirressalto.
bool premido();

// Ativa ou desativa a interpretação de pressões como pedidos SOS.
void definirAtivado(bool valor);

}  // namespace botao
