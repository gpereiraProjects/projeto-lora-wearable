#pragma once

#include "fall_classifier_engine.h"

namespace fall_ml {

struct Diagnostico {
  uint32_t geracao = 0;
  uint32_t avaliacoes = 0;
  uint32_t positivos = 0;
  uint32_t descartesFila = 0;
  uint32_t reiniciosJanela = 0;
  uint32_t tempoUltimoUs = 0;
  uint32_t tempoMaximoUs = 0;
  uint32_t instanteResultadoUs = 0;
  uint32_t sequenciaResultado = 0;
  uint16_t amostrasJanela = 0;
  float probabilidade = 0;
  float picoG = 0;
  bool iniciado = false;
  bool ativo = true;
  bool valido = false;
  bool positivo = false;
};

bool iniciar();
// API de tarefa, nunca ISR. Sem esperas e sem alocacoes por amostra.
void submeter(const Amostra& amostra);
void invalidarJanela();
void definirAtivo(bool ativo);
Diagnostico obterDiagnostico();
uint32_t margemPilha();
// Em modos 0/1 devolve EXATAMENTE a decisao da heuristica, sem consultar ML.
bool selecionarQueda(bool heuristica);

}  // namespace fall_ml
