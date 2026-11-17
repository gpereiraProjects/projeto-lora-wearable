#include "../headers/button.h"

#include "../headers/config.h"

namespace {

bool armado = false;
bool estavel = false;
bool ultimaLeituraBruta = false;
bool ativacaoPendente = false;
bool sosPendente = false;
bool primeiroClique = false;
bool pressaoConsumida = false;

uint32_t alteracaoBrutaEm = 0;
uint32_t inicioPressao = 0;
uint32_t primeiroCliqueEm = 0;

}  // namespace

namespace botao {

// Liga o pull-up interno para que uma pressão feche o GPIO à massa.
void iniciar() {
  pinMode(configuracao::PINO_BOTAO, INPUT_PULLUP);
}

// Define se o botão já pode produzir SOS e limpa eventos antigos.
void definirAtivado(bool valor) {
  armado = valor;
  primeiroClique = false;
  ativacaoPendente = false;
  sosPendente = false;
  pressaoConsumida = false;
}

// Devolve o estado do botão após antirressalto.
bool premido() {
  return estavel;
}

// Aplica antirressalto e reconhece clique, pressão de ativação e SOS.
void atualizar(uint32_t agora) {
  bool leituraBruta = digitalRead(configuracao::PINO_BOTAO) == LOW;

  if (leituraBruta != ultimaLeituraBruta) {
    ultimaLeituraBruta = leituraBruta;
    alteracaoBrutaEm = agora;
  }

  if (leituraBruta != estavel && agora - alteracaoBrutaEm >= configuracao::ANTIRRESSALTO_BOTAO_MS) {
    estavel = leituraBruta;
    if (estavel) {
      inicioPressao = agora;
      pressaoConsumida = false;
      if (armado) {
        sosPendente = true;
      }
    } else if (!armado && !pressaoConsumida) {
      primeiroClique = true;
      primeiroCliqueEm = agora;
    }
  }

  if (!armado && primeiroClique && agora - primeiroCliqueEm > configuracao::SEGUNDA_PRESSAO_MS) {
    primeiroClique = false;
  }

  if (!armado && estavel && primeiroClique && inicioPressao > primeiroCliqueEm &&
      agora - inicioPressao >= configuracao::PRESSAO_ATIVACAO_MS) {
    ativacaoPendente = true;
    pressaoConsumida = true;
    primeiroClique = false;
  }
}

// Devolve e limpa a ativação pendente.
bool consumirAtivacao() {
  bool resultado = ativacaoPendente;
  ativacaoPendente = false;
  return resultado;
}

// Devolve e limpa o pedido de SOS pendente.
bool consumirSos() {
  bool resultado = sosPendente;
  sosPendente = false;
  return resultado;
}

// Confirma que a pressão atual começou durante a janela de cancelamento.
bool cancelamentoIniciadoNaJanela(uint32_t inicio, uint32_t limite) {
  return estavel && (int32_t)(inicioPressao - inicio) >= 0 &&
         (int32_t)(inicioPressao - limite) < 0;
}

// Confirma que a pressão atual já dura o tempo exigido para cancelar.
bool cancelamentoConcluido(uint32_t agora) {
  return estavel && agora - inicioPressao >= configuracao::PRESSAO_CANCELAMENTO_MS;
}

}  // namespace botao
