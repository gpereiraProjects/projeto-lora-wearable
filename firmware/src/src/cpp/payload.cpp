#include "../headers/payload.h"

namespace {

// Escreve um inteiro de 32 bits em ordem big-endian.
void escreverU32(uint8_t* destino, uint32_t valor) {
  destino[0] = valor >> 24;
  destino[1] = valor >> 16;
  destino[2] = valor >> 8;
  destino[3] = valor;
}

}  // namespace

namespace cargaUtil {

// Constrói os 24 bytes de um evento para envio no FPort 3.
void codificar(const Evento& evento, uint8_t saida[COMPRIMENTO]) {
  for (size_t indice = 0; indice < COMPRIMENTO; ++indice) {
    saida[indice] = 0;
  }

  saida[0] = 1;
  saida[1] = (uint8_t)evento.tipo;
  saida[2] = (uint8_t)evento.causa;
  saida[3] = (evento.gps.posicaoValida ? 1 : 0) | (evento.bpmValido ? 2 : 0) |
           (evento.gps.horaValida ? 4 : 0);

  escreverU32(saida + 4, evento.identificador);
  escreverU32(saida + 8, evento.gps.horaValida ? evento.instanteUtc : 0);
  escreverU32(saida + 12, evento.gps.posicaoValida ? (uint32_t)evento.gps.latitudeE6 : 0);
  escreverU32(saida + 16, evento.gps.posicaoValida ? (uint32_t)evento.gps.longitudeE6 : 0);

  saida[20] = evento.bpmValido ? evento.bpm : 0;
  saida[21] = evento.bpmValido ? evento.bpmReferencia : 0;

  uint32_t idade = evento.gps.posicaoValida ? evento.ocorreuMs - evento.gps.ultimoFixMs : 255;
  saida[22] = idade < 255000UL ? idade / 1000UL : 255;
  saida[23] = evento.segundosAteCancelamento;
}

}  // namespace cargaUtil
