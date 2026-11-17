#include "../headers/buzzer.h"

#include "../headers/config.h"

namespace {

enum class Modo { Desligado, Aviso, Morse, Periodico } modo = Modo::Desligado;

uint32_t inicio = 0;
uint32_t inicioPasso = 0;
uint8_t passo = 0;

// SOS como um sinal: ...---...; ponto de 150 ms e traço de 450 ms.
constexpr uint16_t duracoes[] = {
    configuracao::PONTO_MORSE_MS,     configuracao::PONTO_MORSE_MS, configuracao::PONTO_MORSE_MS,
    configuracao::PONTO_MORSE_MS,     configuracao::PONTO_MORSE_MS, configuracao::PONTO_MORSE_MS,
    configuracao::PONTO_MORSE_MS * 3, configuracao::PONTO_MORSE_MS,
    configuracao::PONTO_MORSE_MS * 3, configuracao::PONTO_MORSE_MS,
    configuracao::PONTO_MORSE_MS * 3, configuracao::PONTO_MORSE_MS,
    configuracao::PONTO_MORSE_MS,     configuracao::PONTO_MORSE_MS, configuracao::PONTO_MORSE_MS,
    configuracao::PONTO_MORSE_MS,     configuracao::PONTO_MORSE_MS};

// Aplica ao GPIO o estado atual do padrão sonoro.
void definirSaida(bool ligado) {
  digitalWrite(configuracao::PINO_AVISADOR, ligado ? HIGH : LOW);
}

}  // namespace

namespace avisador {

// Configura o GPIO e garante que o buzzer começa desligado.
void iniciar() {
  pinMode(configuracao::PINO_AVISADOR, OUTPUT);
  definirSaida(false);
}

// Inicia os toques curtos que avisam de uma suspeita automática.
void avisarSuspeita(uint32_t agora) {
  modo = Modo::Aviso;
  inicio = agora;
  definirSaida(true);
}

// Inicia SOS em Morse e prepara os toques periódicos seguintes.
void avisarEmergencia(uint32_t agora) {
  modo = Modo::Morse;
  inicio = inicioPasso = agora;
  passo = 0;
  definirSaida(true);
}

// Interrompe qualquer padrão sonoro.
void silenciar() {
  modo = Modo::Desligado;
  definirSaida(false);
}

// Atualiza o padrão sem usar esperas bloqueantes e impõe o limite de 30 s.
void atualizar(uint32_t agora) {
  if (modo == Modo::Desligado) {
    return;
  }

  if (modo == Modo::Aviso) {
    definirSaida(
        (agora - inicio) %
            (configuracao::AVISO_LIGADO_MS + configuracao::AVISO_DESLIGADO_MS) <
        configuracao::AVISO_LIGADO_MS);
    return;
  }

  if (agora - inicio >= configuracao::LIMITE_AVISADOR_MS) {
    silenciar();
    return;
  }

  if (modo == Modo::Morse) {
    if (agora - inicioPasso >= duracoes[passo]) {
      inicioPasso += duracoes[passo];
      ++passo;
      if (passo >= sizeof(duracoes) / sizeof(duracoes[0])) {
        modo = Modo::Periodico;
        inicioPasso = agora;
        definirSaida(false);
      } else {
        definirSaida((passo % 2) == 0);
      }
    }
    return;
  }

  definirSaida(
      (agora - inicioPasso) %
          (configuracao::ALARME_DESLIGADO_MS + configuracao::ALARME_LIGADO_MS) >=
      configuracao::ALARME_DESLIGADO_MS);
}

}  // namespace avisador
