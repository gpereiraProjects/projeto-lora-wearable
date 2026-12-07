#pragma once

#include <Arduino.h>

#include "types.h"
#include "events.h"

namespace ecra {

/**
 * @brief Inicia I2C e SSD1306 integrado.
 * @param nenhum.
 * @return nenhum; guarda internamente se o OLED foi detetado.
 * @details Usa pinos SDA/SCL e endereço I2C definidos no módulo display.cpp.
 * @note Chamado pelo setup() antes de mostrar qualquer estado.
 */
void iniciar();

struct IndicadoresNormais {
  uint8_t bpm = 0;  // Zero quando a estimativa não é válida.
  bool acelerometroOk = false;
  bool gpsOk = false;
  bool loraOk = false;
};

struct Snapshot {
  eventos::EstadoEcran ecran;
  eventos::EstadoEcranInicializacao inicializacao;
  IndicadoresNormais indicadores;
};
// Mailbox de um snapshot substituivel; nao faz I2C nem espera pelo consumidor.
void publicar(const Snapshot& snapshot);
uint32_t margemPilha();
uint32_t totalFalhasI2c();

/** Avança a animação e só envia o buffer quando a grelha muda. */
void mostrarNormal(const IndicadoresNormais& indicadores, uint32_t agora, bool entrou);

/** Apresenta a causa e os segundos disponíveis para iniciar o cancelamento. */
void mostrarSuspeita(Causa causa, uint32_t segundosRestantes);

/** Apresenta o estado do protocolo após confirmação ou cancelamento. */
void mostrarEstadoEmergencia(bool ativa);

/**
 * @brief Desenha o logotipo LoRa Guardian com o nível de brilho pedido.
 * @param brilho Contraste do OLED entre 0 (apagado) e 255 (máximo).
 * @return nenhum.
 * @details Recria o símbolo de rádio, o nome e o lema em monocromático para 128x64.
 * @note Chamado durante a animação de abertura.
 */
void mostrarLogo(uint8_t brilho);

/**
 * @brief Desenha a animação da roda dentada e o texto "A inicializar".
 * @param quadro Fase de rotação da engrenagem, de 0 a 7.
 * @return nenhum.
 * @details Desenha a engrenagem centrada acima do texto no OLED SSD1306.
 * @note Chamado durante a fase de verificações iniciais.
 */
void mostrarInicializacao(uint8_t quadro);

/**
 * @brief Apresenta o resultado de uma verificação inicial.
 * @param sensor Nome curto do sensor ou serviço verificado.
 * @param resultado Texto "OK", "PENDENTE" ou equivalente.
 * @return nenhum.
 * @details Centra o nome e o resultado; o chamador controla os dois segundos de exposição.
 * @note Chamado pela apresentação da fila de resultados de arranque.
 */
void mostrarResultadoInicializacao(const char* sensor, const char* resultado);

}  // namespace ecra
