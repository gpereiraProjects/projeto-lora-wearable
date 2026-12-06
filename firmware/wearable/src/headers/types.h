#pragma once

#include <Arduino.h>

// Razões possíveis para uma suspeita automática.
enum class Causa : uint8_t {
  Nenhuma = 0,
  Queda = 1,
  Cardiaca = 2,
  Ambas = 3
};

// Tipos de mensagem transmitidos no FPort 3.
enum class TipoEvento : uint8_t {
  SosManual = 1,
  AlarmeAutomatico = 2,
  Cancelamento = 3,
  SinalPeriodico = 4,
  ConfirmacaoResetNormal = 5
};

// Último estado do ECG partilhado entre a tarefa de medição e o firmware.
struct LeituraEcg {
  bool sinalValido = false;
  bool bpmValido = false;
  bool alteracaoCardiaca = false;
  bool arranqueConcluido = false;
  uint8_t bpm = 0;
  uint8_t bpmReferencia = 0;
  uint32_t amostras = 0;
  uint32_t lacunas = 0;
  uint32_t timeoutsAdc = 0;
  uint32_t notificacoesPerdidas = 0;
  uint32_t ultimaAmostraMs = 0;
};

// Último estado do ADXL335 e contadores de amostragem.
struct LeituraAcelerometro {
  bool queda = false;
  bool emMovimento = false;
  bool validado = false;
  uint16_t eixosMv[3] = {};
  float eixosG[3] = {};
  float magnitudeG = 0;
  uint32_t amostras = 0;
  uint32_t lacunas = 0;
  uint32_t ultimaAmostraMs = 0;
};

// Posição, hora UTC e contadores de frases NMEA recebidas.
struct LeituraGps {
  bool snapshotValido = false;
  uint32_t atualizadoMs = 0;
  bool posicaoValida = false;
  bool horaValida = false;
  bool satelitesValidos = false;
  bool hdopValido = false;
  int32_t latitudeE6 = 0;
  int32_t longitudeE6 = 0;
  uint32_t instanteUtc = 0;
  uint32_t ultimoFixMs = 0;
  uint32_t idadeFixMs = 0;
  uint32_t caracteresNmea = 0;
  uint32_t checksumsPassados = 0;
  uint32_t errosChecksum = 0;
  uint32_t frasesComFix = 0;
  uint8_t satelites = 0;
  float hdop = 0;
};

// Dados de um evento preparados para a fila LoRaWAN.
struct Evento {
  TipoEvento tipo = TipoEvento::SinalPeriodico;
  Causa causa = Causa::Nenhuma;
  uint32_t identificador = 0;
  uint32_t ocorreuMs = 0;
  uint32_t instanteUtc = 0;
  uint8_t bpm = 0;
  uint8_t bpmReferencia = 0;
  uint8_t segundosAteCancelamento = 0;
  bool bpmValido = false;
  bool verificarComunicacao = false;
  LeituraGps gps;
};
