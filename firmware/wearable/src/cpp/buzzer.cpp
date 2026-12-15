#include "../headers/buzzer.h"

#include "../headers/config.h"
#include <freertos/task.h>

namespace {

TaskHandle_t proprietario = nullptr;
void exigirProprietario() { configASSERT(xTaskGetCurrentTaskHandle() == proprietario); }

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

/**
 * @brief Escreve o nível lógico do buzzer.
 * @param ligado true para ativar o GPIO; false para o colocar em LOW.
 * @return nenhum.
 * @details Traduz o estado lógico recebido para HIGH/LOW no pino configurado do
 * avisador eletromagnético ativo TMB12A05 da montagem final (GPIO23).
 * Não contém temporizações nem espera pelo fim do som.
 * @note Função interna chamada por todas as operações de padrão sonoro.
 */
void definirSaida(bool ligado) {
  static int ultimaSaida = -1;
  const int nivel = ligado ? HIGH : LOW;
  if (nivel == ultimaSaida) return;
  digitalWrite(configuracao::PINO_AVISADOR, nivel);
  ultimaSaida = nivel;
}

}  // namespace

namespace avisador {

/**
 * @brief Inicializa a saída do buzzer em estado desligado.
 * @param nenhum.
 * @return nenhum.
 * @details Configura o GPIO como OUTPUT e força o nível LOW através de definirSaida().
 * O modo inicial permanece Desligado.
 * @note Chamada por eventos::iniciar() durante o arranque.
 */
void iniciar() {
  proprietario = xTaskGetCurrentTaskHandle();
  pinMode(configuracao::PINO_AVISADOR, OUTPUT);
  definirSaida(false);
}

/**
 * @brief Inicia o padrão repetido de aviso durante uma suspeita automática.
 * @param agora Instante monotónico em milissegundos usado como origem da cadência.
 * @return nenhum.
 * @details Seleciona Modo::Aviso, guarda o instante inicial e liga imediatamente a
 * saída. avisador::atualizar() alterna depois os intervalos ligado/desligado.
 * @note Invocada por eventos::atualizar() ao entrar no estado Suspeita.
 */
void avisarSuspeita(uint32_t agora) {
  exigirProprietario();
  modo = Modo::Aviso;
  inicio = agora;
  definirSaida(true);
}

/**
 * @brief Inicia SOS em Morse e agenda o alarme periódico subsequente.
 * @param agora Instante monotónico em milissegundos que marca o início do SOS.
 * @return nenhum.
 * @details Seleciona Modo::Morse, inicializa o relógio global e o do primeiro símbolo,
 * repõe o índice do padrão e ativa o buzzer. A máquina de estados avança os símbolos
 * sem bloquear e muda para Modo::Periodico ao terminar a sequência.
 * @note Invocada quando eventos::atualizar() confirma uma emergência.
 */
void avisarEmergencia(uint32_t agora) {
  exigirProprietario();
  modo = Modo::Morse;
  inicio = inicioPasso = agora;
  passo = 0;
  definirSaida(true);
}

/**
 * @brief Cancela o padrão em curso e desliga o buzzer.
 * @param nenhum.
 * @return nenhum.
 * @details Define Modo::Desligado e força a saída para LOW, independentemente da fase
 * anterior (aviso, Morse ou alarme periódico).
 * @note Usada após cancelamento e quando se atinge o limite máximo de sinalização.
 */
void silenciar() {
  exigirProprietario();
  modo = Modo::Desligado;
  definirSaida(false);
}

/**
 * @brief Avança a máquina de estados do buzzer sem esperas bloqueantes.
 * @param agora Instante monotónico atual em milissegundos.
 * @return nenhum.
 * @details Em Aviso calcula a fase por módulo; em Morse avança símbolos quando expira
 * a duração correspondente; em Periodico alterna os tempos de alarme. Exceto no aviso
 * de suspeita, silencia ao atingir LIMITE_AVISADOR_MS. Todas as transições apenas
 * atualizam o GPIO e regressam imediatamente.
 * @note Chamada em cada ciclo por eventos::atualizar().
 */
void atualizar(uint32_t agora) {
  exigirProprietario();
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
