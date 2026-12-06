#pragma once

#include "payload.h"
#include <array>
#include <cstring>
#include <type_traits>

// Apenas estado interno. Nenhum destes campos e acrescentado ao protocolo de radio.
namespace entregas {

constexpr size_t TOTAL_CLASSES = 4;
constexpr size_t CAPACIDADE_DURAVEL = 8;
using Carga = std::array<uint8_t, cargaUtil::COMPRIMENTO>;

inline bool emergencia(TipoEvento tipo) {
  return tipo == TipoEvento::SosManual || tipo == TipoEvento::AlarmeAutomatico;
}

inline size_t classe(TipoEvento tipo) {
  return emergencia(tipo) ? 0 : tipo == TipoEvento::ConfirmacaoResetNormal ? 1 :
         tipo == TipoEvento::Cancelamento ? 2 : 3;
}

inline bool duravel(TipoEvento tipo) {
  return emergencia(tipo) || tipo == TipoEvento::ConfirmacaoResetNormal;
}

inline uint32_t lerU32(const Carga& carga, size_t i) {
  return (uint32_t)carga[i] << 24 | (uint32_t)carga[i + 1] << 16 |
         (uint32_t)carga[i + 2] << 8 | carga[i + 3];
}

inline bool corresponde(const Carga& carga, TipoEvento tipo, uint32_t id) {
  return carga[0] == 1 && carga[1] == (uint8_t)tipo && lerU32(carga, 4) == id;
}

inline Carga capturar(const Evento& evento) {
  Carga carga{};
  cargaUtil::codificar(evento, carga.data());
  return carga;
}

inline Evento recuperar(const Carga& carga, uint32_t agora) {
  Evento evento;
  evento.tipo = (TipoEvento)carga[1];
  evento.causa = (Causa)carga[2];
  evento.identificador = lerU32(carga, 4);
  evento.ocorreuMs = agora;
  evento.instanteUtc = lerU32(carga, 8);
  evento.gps.posicaoValida = carga[3] & 1;
  evento.bpmValido = carga[3] & 2;
  evento.gps.horaValida = carga[3] & 4;
  evento.gps.instanteUtc = evento.instanteUtc;
  evento.gps.latitudeE6 = (int32_t)lerU32(carga, 12);
  evento.gps.longitudeE6 = (int32_t)lerU32(carga, 16);
  // millis() nao sobrevive ao reboot: rebasear, preservando a idade na ocorrencia.
  evento.gps.idadeFixMs = (uint32_t)carga[22] * 1000UL;
  evento.gps.ultimoFixMs = agora - evento.gps.idadeFixMs;
  evento.bpm = carga[20];
  evento.bpmReferencia = carga[21];
  evento.segundosAteCancelamento = carga[23];
  return evento;
}

inline bool cargaValida(const Carga& carga) {
  if (carga[0] != 1 || !duravel((TipoEvento)carga[1]) || !lerU32(carga, 4) ||
      carga[2] > 3 || (carga[3] & 0xF8)) return false;
  return carga[1] == (uint8_t)TipoEvento::AlarmeAutomatico ? carga[2] != 0 : carga[2] == 0;
}

struct RegistroDuravel {
  uint32_t assinatura = 0x47445231;  // GDR1
  uint32_t versao = 1;
  uint8_t ativa = 0;
  uint8_t porEntregar = 0;
  uint8_t reservado[2] = {};
  Carga alarme{};
  Carga ultimaConfirmacao{};  // Tombstone para RESET_NORMAL repetido em modo normal.
  std::array<Carga, CAPACIDADE_DURAVEL> pendentes{};

  int procurar(TipoEvento tipo, uint32_t id) const {
    for (size_t i = 0; i < pendentes.size(); ++i)
      if (corresponde(pendentes[i], tipo, id)) return (int)i;
    return -1;
  }

  int adicionar(const Carga& carga) {
    int existente = procurar((TipoEvento)carga[1], lerU32(carga, 4));
    if (existente >= 0) return existente;
    for (size_t i = 0; i < pendentes.size(); ++i) {
      if (!pendentes[i][0]) { pendentes[i] = carga; return (int)i; }
    }
    return -1;
  }

  bool valido() const {
    if (assinatura != 0x47445231 || versao != 1 || ativa > 1 || porEntregar > 1 ||
        (porEntregar && !ativa)) return false;
    if (ativa && (!cargaValida(alarme) || !emergencia((TipoEvento)alarme[1]))) return false;
    if (ultimaConfirmacao[0] && (!cargaValida(ultimaConfirmacao) ||
        ultimaConfirmacao[1] != (uint8_t)TipoEvento::ConfirmacaoResetNormal)) return false;
    for (const auto& carga : pendentes)
      if (carga[0] && !cargaValida(carga)) return false;
    return true;
  }
};
static_assert(sizeof(RegistroDuravel) == 252, "Rever a versao/migracao do blob NVS");
static_assert(std::is_trivially_copyable<RegistroDuravel>::value, "NVS exige bytes copiaveis");

struct PendenteRadio {
  Evento evento;
  bool ocupado = false;
  bool tentou = false;
  bool ackRecebido = false;
  uint32_t ultimaTentativa = 0;
  uint32_t esperaRetry = 0;
  uint8_t falhas = 0;
};

// Um pendente por classe; retries inferiores nunca escondem uma emergencia nova.
inline int selecionar(const std::array<PendenteRadio, TOTAL_CLASSES>& pendentes,
                      uint32_t agora, uint32_t intervaloRetry,
                      const std::array<uint32_t, TOTAL_CLASSES>& indisponivel = {}) {
  for (size_t i = 0; i < pendentes.size(); ++i) {
    const auto& p = pendentes[i];
    if (p.ocupado && !p.ackRecebido && !indisponivel[i] &&
        (!p.tentou || agora - p.ultimaTentativa >= (p.esperaRetry ? p.esperaRetry : intervaloRetry))) return (int)i;
    // Enquanto houver emergencia por confirmar, nao gastar airtime em inferiores.
    if (i == 0 && p.ocupado && !p.ackRecebido) return -1;
  }
  return -1;
}

}  // namespace entregas
