#include "../headers/payload.h"

namespace {

/**
 * @brief Escreve um inteiro sem sinal de 32 bits em big-endian.
 * @param destino Endereço do primeiro dos quatro bytes de destino.
 * @param valor Valor cujos bytes serão serializados do mais significativo ao menos significativo.
 * @return nenhum.
 * @details Extrai sucessivamente os grupos de bits 31..24, 23..16, 15..8 e 7..0 para
 * destino[0..3]. A memória de destino tem de conter pelo menos quatro bytes.
 * @note Helper privado chamado por cargaUtil::codificar().
 */
void escreverU32(uint8_t* destino, uint32_t valor) {
  destino[0] = valor >> 24;
  destino[1] = valor >> 16;
  destino[2] = valor >> 8;
  destino[3] = valor;
}

}  // namespace

namespace cargaUtil {

/**
 * @brief Codifica um evento no formato binário versionado de 24 bytes do FPort 3.
 * @param evento Evento com tipo, causa, ID, tempos, dados GPS e BPM.
 * @param saida Buffer de saída que deve conter pelo menos COMPRIMENTO bytes.
 * @return nenhum; preenche o buffer in-place.
 * @details Zera o buffer, grava versão/tipo/causa/flags, ID e época UTC em big-endian,
 * coordenadas signed em graus vezes 10^6, BPM, idade do fix saturada e segundos para
 * cancelamento. Campos inválidos são serializados como zero e distinguidos pelas flags.
 * @note Usada pela tarefa LoRaWAN imediatamente antes de sendReceive(); decoder parceiro
 * encontra-se em js/ttn_payload_formatter.js.
 */
void codificar(const Evento& evento, uint8_t saida[COMPRIMENTO]) {
  const bool bpmValido = evento.bpmValido && evento.bpm >= 1 && evento.bpm <= 250 &&
                         evento.bpmReferencia >= 1 && evento.bpmReferencia <= 250;
  for (size_t indice = 0; indice < COMPRIMENTO; ++indice) {
    saida[indice] = 0;
  }

  saida[0] = 1;
  saida[1] = (uint8_t)evento.tipo;
  saida[2] = (uint8_t)evento.causa;
  saida[3] = (evento.gps.posicaoValida ? 1 : 0) | (bpmValido ? 2 : 0) |
           (evento.gps.horaValida ? 4 : 0);

  escreverU32(saida + 4, evento.identificador);
  escreverU32(saida + 8, evento.gps.horaValida ? evento.instanteUtc : 0);
  escreverU32(saida + 12, evento.gps.posicaoValida ? (uint32_t)evento.gps.latitudeE6 : 0);
  escreverU32(saida + 16, evento.gps.posicaoValida ? (uint32_t)evento.gps.longitudeE6 : 0);

  saida[20] = bpmValido ? evento.bpm : 0;
  saida[21] = bpmValido ? evento.bpmReferencia : 0;

  // Um snapshot publicado depois do instante do evento nao pode causar underflow.
  const int32_t diferenca = (int32_t)(evento.ocorreuMs - evento.gps.ultimoFixMs);
  const uint32_t idade = diferenca < 0 ? evento.gps.idadeFixMs : (uint32_t)diferenca;
  saida[22] = evento.gps.posicaoValida && idade < 255000UL ? idade / 1000UL : 255;
  saida[23] = evento.segundosAteCancelamento;
}

}  // namespace cargaUtil
