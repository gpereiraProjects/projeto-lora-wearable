#include "../headers/button.h"

#include "../headers/config.h"

namespace {

bool estavel = false;
bool ultimaLeituraBruta = false;
bool sosPendente = false;

uint32_t alteracaoBrutaEm = 0;
uint32_t inicioPressao = 0;

}  // namespace

namespace botao {

// Liga o pull-up interno para que uma pressão feche o GPIO à massa.
void iniciar() {
  pinMode(configuracao::PINO_BOTAO, INPUT_PULLUP);
  estavel = digitalRead(configuracao::PINO_BOTAO) == LOW;
  ultimaLeituraBruta = estavel;
  alteracaoBrutaEm = millis();
  inicioPressao = estavel ? alteracaoBrutaEm : 0;
  sosPendente = false;
}

// Devolve o estado do botão após antirressalto.
bool premido() {
  return estavel;
}

// Aplica antirressalto e reconhece uma nova pressão como pedido de SOS.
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
      sosPendente = true;
    }
  }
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
