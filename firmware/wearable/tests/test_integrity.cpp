// Executa events.cpp, payload.cpp e buzzer.cpp reais com perifericos/NVS simulados.
#include "../src/headers/delivery.h"
#include "../src/headers/adc_lock.h"
#include "../src/headers/button.h"
#include "../src/headers/buzzer.h"
#include <iostream>
#include <vector>

namespace simulacao {
bool sos = false, queda = false, cardiaca = false, radioIniciado = false;
bool aceitarFilas = true, sensoresDisponiveis = true;
std::vector<Evento> enviados;
}
SemaphoreHandle_t mutexAdcSensores = (void*)1;
namespace botao {
void iniciar() { simulacao::sos = false; }
void atualizar(uint32_t) {}
bool consumirSos() { bool valor = simulacao::sos; simulacao::sos = false; return valor; }
bool cancelamentoIniciadoNaJanela(uint32_t, uint32_t) { return false; }
bool cancelamentoConcluido(uint32_t) { return false; }
}
namespace acelerometro {
bool iniciar() { simulacao::sensoresDisponiveis = mutexAdcSensores; return mutexAdcSensores; }
void definirAtivo(bool) {}
LeituraAcelerometro obterLeitura() {
  LeituraAcelerometro leitura;
  leitura.validado = simulacao::sensoresDisponiveis;
  return leitura;
}
bool consumirQueda() { bool valor = simulacao::queda; simulacao::queda = false; return valor; }
}
namespace ecg {
bool iniciar() { return mutexAdcSensores; }
LeituraEcg obterLeitura() {
  LeituraEcg leitura;
  leitura.sinalValido = leitura.bpmValido = simulacao::sensoresDisponiveis;
  leitura.bpm = 72; leitura.bpmReferencia = 71;
  return leitura;
}
bool consumirAlteracaoCardiaca() { bool valor = simulacao::cardiaca; simulacao::cardiaca = false; return valor; }
}
namespace sensorGps {
bool iniciar() { return true; }
LeituraGps obterLeitura() { return {}; }
}
namespace lorawan {
bool iniciar(bool) { simulacao::radioIniciado = true; return true; }
bool comunicacaoConfirmada() { return true; }
void definirEmergencia(bool) {}
bool enfileirar(const Evento& evento) {
  if (!simulacao::aceitarFilas) return false;
  simulacao::enviados.push_back(evento); return true;
}
}

#include "../src/cpp/events.cpp"

void arrancar(bool conservarNvs = false, bool adc = true) {
  if (!conservarNvs) nvsTeste::dados.clear();
  nvsTeste::abre = nvsTeste::grava = true;
  relogioTeste = 0;
  tarefaAtualTeste = (void*)1;
  mutexAdcSensores = adc ? (void*)1 : nullptr;
  modo = Modo::Inicializar;
  registro = {}; registroLegivel = true; persistenciaPendente = false;
  ultimaPersistencia = 0; alarmeEmFila = false; pendentesEmFila.fill(false);
  quedaInicialPendente = coracaoInicialPendente = false;
  descartesLocais = reposicoesRetidas = pedidoResetPendente = ultimaTentativaReset = 0;
  tentouReset = false; idResetPublicado = 0;
  temNaoEnviado = cancelamentoVisivel = false; identificadorAtivo = 0; causa = Causa::Nenhuma;
  simulacao::queda = simulacao::cardiaca = false;
  simulacao::aceitarFilas = true; simulacao::radioIniciado = false;
  simulacao::enviados.clear();
  eventos::iniciar();
  avisador::silenciar(); // Equivalente ao GPIO/modo inicial depois de um reboot.
}

void atualizarEm(uint32_t instante) { relogioTeste = instante; eventos::atualizar(instante); }
uint32_t sos() {
  simulacao::sos = true;
  atualizarEm(relogioTeste + 10);
  assert(modo == Modo::Alarme && registro.ativa && registro.porEntregar);
  return identificadorAtivo;
}
void pedirReset() {
  tarefaAtualTeste = (void*)2; // Core/tarefa do radio.
  assert(eventos::comandoResetNormalRecebido());
  tarefaAtualTeste = (void*)1;
}
void confirmar(TipoEvento tipo, uint32_t id) {
  tarefaAtualTeste = (void*)2;
  assert(eventos::notificarEntregaConfirmada(tipo, id));
  tarefaAtualTeste = (void*)1;
  atualizarEm(relogioTeste + 10);
}
size_t contar(TipoEvento tipo, uint32_t id) {
  return std::count_if(simulacao::enviados.begin(), simulacao::enviados.end(),
    [&](const Evento& e) { return e.tipo == tipo && e.identificador == id; });
}

void testarPayload() {
  Evento e;
  e.tipo = TipoEvento::SosManual; e.identificador = 42;
  e.bpmValido = true; e.bpm = 78; e.bpmReferencia = 0;
  auto carga = entregas::capturar(e);
  assert(!(carga[3] & 2) && carga[20] == 0 && carga[21] == 0 && carga[22] == 255);
  for (uint8_t referencia : {uint8_t(1), uint8_t(250), uint8_t(251)}) {
    e.bpmReferencia = referencia; carga = entregas::capturar(e);
    assert(bool(carga[3] & 2) == (referencia <= 250));
  }
  e.bpmReferencia = 71; e.gps.posicaoValida = true;
  e.ocorreuMs = 100; e.gps.ultimoFixMs = 105; e.gps.idadeFixMs = 0;
  assert(entregas::capturar(e)[22] == 0); // Snapshot posterior, sem underflow.
  e.ocorreuMs = 5; e.gps.ultimoFixMs = UINT32_MAX - 2994;
  carga = entregas::capturar(e);
  assert(carga[22] == 3); // Rollover legitimo.
  assert(entregas::capturar(entregas::recuperar(carga, 10)) == carga);
}

void testarPrioridades() {
  std::array<entregas::PendenteRadio, entregas::TOTAL_CLASSES> p{};
  p[3].ocupado = true; p[2].ocupado = p[2].tentou = true;
  p[2].ultimaTentativa = 100;
  assert(entregas::selecionar(p, 200, 60000) == 3);
  p[0].ocupado = true;
  assert(entregas::selecionar(p, 200, 60000) == 0); // SOS ultrapassa cancelamento em retry + HB.
  p[0].tentou = true; p[0].ultimaTentativa = UINT32_MAX - 100;
  assert(entregas::selecionar(p, 10, 60000) == -1);
  assert(entregas::selecionar(p, 60000, 60000) == 0);
  std::array<uint32_t, entregas::TOTAL_CLASSES> quota{};
  quota[0] = 1000;
  assert(entregas::selecionar(p, 60000, 60000, quota) == -1);
  p[0] = {}; p[1].ocupado = true; quota[1] = 86400000;
  p[2] = {};
  assert(entregas::selecionar(p, 60000, 60000, quota) == 3); // Sem busy-loop no tipo 5 sem quota.
}

void testarRebootEReposicao() {
  arrancar(); const uint32_t id = sos();
  assert(contar(TipoEvento::SosManual, id) == 1);
  arrancar(true);
  assert(modo == Modo::Alarme && identificadorAtivo == id);
  assert(contar(TipoEvento::SosManual, id) == 1);
  pedirReset();
  assert(modo == Modo::Alarme); // A tarefa do radio nao altera modo nem buzzer.
  atualizarEm(10);
  assert(modo == Modo::Normal && !registro.ativa);
  assert(registro.procurar(TipoEvento::SosManual, id) >= 0);
  assert(contar(TipoEvento::ConfirmacaoResetNormal, id) == 0); // Aguarda o alarme.
  confirmar(TipoEvento::SosManual, id);
  assert(contar(TipoEvento::ConfirmacaoResetNormal, id) == 1);
  arrancar(true); // Perda da confirmacao no ar, antes de ACK.
  assert(!registro.ativa && contar(TipoEvento::ConfirmacaoResetNormal, id) == 1);
  confirmar(TipoEvento::ConfirmacaoResetNormal, id);
  assert(registro.procurar(TipoEvento::ConfirmacaoResetNormal, id) < 0);
  arrancar(true);
  assert(contar(TipoEvento::ConfirmacaoResetNormal, id) == 0);
  pedirReset(); atualizarEm(10); // Comando repetido apos ACK: idempotente.
  assert(contar(TipoEvento::ConfirmacaoResetNormal, id) == 1);
  const uint32_t novo = sos();
  assert(novo != id);
  pedidoResetPendente = id; tentouReset = false;
  atualizarEm(30);
  assert(modo == Modo::Alarme && identificadorAtivo == novo); // Pedido local antigo nao repoe novo ID.
}

void testarFalhas() {
  arrancar(false, false);
  assert(simulacao::radioIniciado);
  modo = Modo::Falha;
  const uint32_t id = sos();
  nvsTeste::grava = false;
  pedirReset(); atualizarEm(20);
  assert(modo == Modo::Alarme && registro.ativa);
  nvsTeste::grava = true; atualizarEm(1020);
  assert(modo == Modo::Normal && registro.procurar(TipoEvento::ConfirmacaoResetNormal, id) >= 0);

  arrancar(); sos();
  for (size_t i = 0; i < registro.pendentes.size(); ++i) {
    Evento e; e.tipo = TipoEvento::SosManual; e.identificador = 100 + i;
    registro.pendentes[i] = entregas::capturar(e);
  }
  const auto anterior = registro;
  pedirReset(); atualizarEm(20);
  assert(modo == Modo::Alarme && std::memcmp(&registro, &anterior, sizeof(registro)) == 0);
  assert(eventos::totalReposicoesRetidas() == 1);
  confirmar(TipoEvento::SosManual, 100);
  confirmar(TipoEvento::SosManual, 101);
  atualizarEm(1020);
  assert(modo == Modo::Normal); // Reset retido e reaplicado depois de haver espaco.

  arrancar(); simulacao::aceitarFilas = false;
  const uint32_t retido = sos();
  assert(registro.porEntregar && !alarmeEmFila);
  Evento cancelamento; cancelamento.tipo = TipoEvento::Cancelamento;
  colocarNaFila(cancelamento);
  Evento heartbeat; colocarNaFila(heartbeat);
  assert(naoEnviado.tipo == TipoEvento::Cancelamento && eventos::totalDescartesLocais() == 1);
  simulacao::aceitarFilas = true; atualizarEm(20);
  assert(contar(TipoEvento::SosManual, retido) == 1);
}

void testarInicializacao() {
  arrancar(); simulacao::cardiaca = true;
  atualizarEm(1000);
  assert(modo == Modo::Inicializar && coracaoInicialPendente);
  for (uint32_t t = 2000; t <= 40000 && modo == Modo::Inicializar; t += 1000) atualizarEm(t);
  assert(modo == Modo::Suspeita && causa == Causa::Cardiaca);
  atualizarEm(suspeitaEm + 7001);
  assert(modo == Modo::Alarme && registro.alarme[1] == 2 && registro.alarme[2] == 2);
}

void testarMigracaoEConfirmacaoInterrompida() {
  arrancar();
  nvsTeste::dados["guardian/emergency"] = {1};
  nvsTeste::dados["guardian/emergency_cause"] = {2};
  Preferences legado;
  legado.begin("guardian", false); legado.putUInt("emergency_id", 52); legado.end();
  nvsTeste::dados.erase("guardian/delivery_v1");
  arrancar(true);
  assert(modo == Modo::Alarme && identificadorAtivo == 52 && causa == Causa::Cardiaca);
  atualizarEm(1000);
  assert(nvsTeste::dados.count("guardian/delivery_v1"));
  nvsTeste::grava = false;
  confirmar(TipoEvento::AlarmeAutomatico, 52); // ACK recebido, commit interrompido.
  assert(persistenciaPendente);
  arrancar(true);
  assert(contar(TipoEvento::AlarmeAutomatico, 52) == 1); // Apenas repeticao com o mesmo ID.
  assert(registro.valido());

  const auto desconhecido = std::vector<uint8_t>{1, 2, 3};
  nvsTeste::dados["guardian/delivery_v1"] = desconhecido;
  arrancar(true);
  assert(!registroLegivel);
  sos(); // Erro NVS nao impede notificacao em RAM.
  assert(nvsTeste::dados["guardian/delivery_v1"] == desconhecido);
}

int main() {
  testarPayload(); testarPrioridades(); testarRebootEReposicao(); testarFalhas(); testarInicializacao();
  testarMigracaoEConfirmacaoInterrompida();
  arrancar();
  avisador::avisarSuspeita(0);
  const unsigned escritas = escritasGpioTeste;
  for (unsigned t = 0; t < 500; t += 10) avisador::atualizar(t);
  assert(escritasGpioTeste == escritas);
  avisador::atualizar(500);
  assert(escritasGpioTeste == escritas + 1);
  std::cout << "Integridade: payload, prioridades, reboot, ACK, reset, NVS/ADC e arranque OK\n";
}
