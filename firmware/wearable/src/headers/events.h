#pragma once

#include <Arduino.h>

#include "config.h"
#include "types.h"

namespace eventos {

enum class Ecran : uint8_t {
  Inicializacao, Normal, Suspeita, EmergenciaAtiva, EmergenciaCancelada, Falha
};

struct EstadoEcran {
  Ecran tipo = Ecran::Inicializacao;
  Causa causa = Causa::Nenhuma;
  uint32_t segundosRestantes = 0;  // Zero durante uma pressão válida após o prazo.
};

enum class EtapaEcranInicializacao : uint8_t { Logo, TextoInicializar, Resultados };

struct EstadoEcranInicializacao {
  EtapaEcranInicializacao etapa = EtapaEcranInicializacao::Logo;
  const char* sensor = nullptr;
  const char* resultado = nullptr;
  uint8_t quadroAnimacao = 0;
  uint8_t brilhoLogo = 0;
};

struct Opcoes {
  const char* espacoEmergencia = "guardian";  // Nome NVS com duração estática.
  bool diagnosticoUplink = false;
};

/**
 * @brief Inicializa botão, buzzer, sensores e camada LoRaWAN.
 * @param opcoes Configuração da persistência de emergência e do diagnóstico de uplink.
 * @return nenhum; falhas de inicialização são reportadas e o estado pode ficar em Falha.
 * @details Verifica o mutex ADC, arranca módulos concorrentes e ativa estado inicial.
 * @note Chamado uma vez por setup().
 */
void iniciar(const Opcoes& opcoes = {});

/**
 * @brief Avança a lógica de SOS, suspeita, cancelamento e heartbeat.
 * @param agora Instante monotónico atual em milissegundos.
 * @param periodoSinalMs Intervalo do heartbeat. Zero suspende os envios periódicos.
 * @return nenhum.
 * @details Atualiza botão/buzzer, consome flags de sensores e transita entre estados,
 * enfileirando eventos quando apropriado.
 * @note Chamado repetidamente por loop().
 */
void atualizar(uint32_t agora, uint32_t periodoSinalMs = configuracao::PERIODO_SINAL_MS);

/** Enfileira RESET_NORMAL para o loopTask; true significa pedido aceite, nao reposicao aplicada. */
bool comandoResetNormalRecebido();

/** O radio publica apenas ACK de eventos duraveis; o loopTask atualiza a NVS. */
bool notificarEntregaConfirmada(TipoEvento tipo, uint32_t id);
uint32_t totalDescartesLocais();
uint32_t totalReposicoesRetidas();

/** Lê RESET_NORMAL terminado por CR ou LF na consola USB. Devolve true se repôs uma emergência. */
bool lerComandoResetSerie();

/** Devolve a apresentação atual após atualizar o gestor de eventos. */
EstadoEcran obterEstadoEcran(uint32_t agora);

/**
 * @brief Obtém a apresentação atual da fase inicial para o OLED.
 * @param nenhum.
 * @return Estado com animação ou resultado em exibição.
 * @details Os resultados são mantidos por DURACAO_RESULTADO_INICIAL_MS e apresentados
 * pela ordem em que cada verificação terminou. A animação roda enquanto não há resultado.
 * @note Chamado pelo loop principal; os textos devolvidos são constantes estáticas.
 */
EstadoEcranInicializacao obterEstadoEcranInicializacao();

}  // namespace eventos
