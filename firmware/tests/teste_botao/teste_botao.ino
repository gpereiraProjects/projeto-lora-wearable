#include "../../wearable/src/headers/button.h"
#include "../../wearable/src/headers/config.h"

namespace {

bool suspeitaAtiva = false;
bool aCancelar = false;
bool estavaPremido = false;
uint32_t inicioSuspeita = 0;
uint32_t inicioPressao = 0;

}  // namespace

void setup() {
  Serial.begin(115200);
  botao::iniciar();
  estavaPremido = botao::premido();
  inicioPressao = millis();
  Serial.printf("Botao GPIO %d, ativo em LOW.\n", configuracao::PINO_BOTAO);
  Serial.printf("Envie 'j' para abrir uma janela de %lu ms. Mantenha o botao premido por %lu ms.\n",
                (unsigned long)configuracao::JANELA_CANCELAMENTO_MS,
                (unsigned long)configuracao::PRESSAO_CANCELAMENTO_MS);
  Serial.println("Fora da janela, experimente tres cliques consecutivos para SOS.");
}

void loop() {
  const uint32_t agora = millis();
  botao::atualizar(agora);

  if (Serial.read() == 'j' && !suspeitaAtiva) {
    inicioSuspeita = agora;
    // Tal como no firmware, uma pressão já reconhecida antes da suspeita não a cancela.
    suspeitaAtiva = true;
    aCancelar = false;
    Serial.println("Suspeita simulada. Janela de cancelamento aberta.");
  }

  const bool premido = botao::premido();
  if (premido != estavaPremido) {
    estavaPremido = premido;
    if (premido) {
      inicioPressao = agora;
      Serial.println("Pressao reconhecida.");
    } else {
      Serial.printf("Botao solto apos %lu ms de pressao estabilizada.\n",
                    (unsigned long)(agora - inicioPressao));
    }
  }

  if (botao::consumirSos()) {
    Serial.println("SOS manual reconhecido (tres cliques).");
    suspeitaAtiva = false;
  }

  if (suspeitaAtiva) {
    const uint32_t limite = inicioSuspeita + configuracao::JANELA_CANCELAMENTO_MS;
    const bool inicioValido = botao::cancelamentoIniciadoNaJanela(inicioSuspeita, limite);
    const bool expirou = agora - inicioSuspeita >= configuracao::JANELA_CANCELAMENTO_MS;
    if (inicioValido && botao::cancelamentoConcluido(agora)) {
      Serial.printf("Suspeita cancelada apos %lu ms de pressao.\n",
                    (unsigned long)(agora - inicioPressao));
      suspeitaAtiva = false;
    } else if (expirou && !inicioValido) {
      Serial.println("Janela terminou sem cancelamento. O firmware ativaria a emergencia.");
      suspeitaAtiva = false;
    } else if (expirou && !aCancelar) {
      Serial.println("Janela terminou com pressao iniciada a tempo. A aguardar conclusao.");
      aCancelar = true;
    }
  }

  delay(configuracao::PERIODO_CICLO_MS);
}
