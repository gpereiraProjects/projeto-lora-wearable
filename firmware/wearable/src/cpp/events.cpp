#include "../headers/events.h"

#include "../headers/accelerometer.h"
#include "../headers/adc_lock.h"
#include "../headers/button.h"
#include "../headers/buzzer.h"
#include "../headers/config.h"
#include "../headers/ecg.h"
#include "../headers/gps.h"
#include "../headers/lorawan.h"
#include "../headers/types.h"

#include <Preferences.h>
#include "../headers/log.h"
#include <esp_system.h>
#include <esp_random.h>
#include <atomic>
#include <cstring>
#include <freertos/queue.h>
#include <freertos/task.h>
#include "../headers/delivery.h"

namespace {

enum class Modo : uint8_t { Inicializar, Normal, Suspeita, Alarme, Falha };
// Toda a maquina de estados pertence ao loopTask (incluindo setup()).
Modo modo = Modo::Inicializar;
TaskHandle_t proprietario = nullptr;
std::atomic<uint32_t> idResetPublicado{0};
StaticQueue_t controlePedidosReset;
uint8_t memoriaPedidosReset[sizeof(uint32_t)];
QueueHandle_t pedidosReset = nullptr;
struct EntregaConfirmada { TipoEvento tipo; uint32_t id; };
StaticQueue_t controleConfirmacoes;
uint8_t memoriaConfirmacoes[16 * sizeof(EntregaConfirmada)];
QueueHandle_t confirmacoes = nullptr;

entregas::RegistroDuravel registro;
bool registroLegivel = true;
bool persistenciaPendente = false;
uint32_t ultimaPersistencia = 0;
bool alarmeEmFila = false;
std::array<bool, entregas::CAPACIDADE_DURAVEL> pendentesEmFila{};
bool quedaInicialPendente = false;
bool coracaoInicialPendente = false;
uint32_t descartesLocais = 0;
uint32_t reposicoesRetidas = 0;
uint32_t pedidoResetPendente = 0;
uint32_t ultimaTentativaReset = 0;
bool tentouReset = false;

void exigirProprietario() { configASSERT(xTaskGetCurrentTaskHandle() == proprietario); }

eventos::Opcoes opcoesAtuais;

bool guardarRegistro(const entregas::RegistroDuravel& seguinte) {
  if (!registroLegivel) return false;
  Preferences preferencias;
  if (!preferencias.begin(opcoesAtuais.espacoEmergencia, false)) return false;
  bool ok = preferencias.putBytes("delivery_v1", &seguinte, sizeof(seguinte)) == sizeof(seguinte);
  preferencias.end();
  return ok;
}

void persistirRegistro() {
  persistenciaPendente = !guardarRegistro(registro);
  ultimaPersistencia = millis();
  if (persistenciaPendente) Serial.println("Emergency NVS write failed; retained in RAM for retry");
}


uint32_t ativadoEm = 0;
uint32_t ultimoSinalPeriodico = 0;
uint32_t suspeitaEm = 0;
uint32_t cancelamentoEm = 0;
bool cancelamentoVisivel = false;
uint32_t identificadorAtivo = 0;
Causa causa = Causa::Nenhuma;
Evento naoEnviado;
bool temNaoEnviado = false;

enum class TesteInicializacao : uint8_t { Acelerometro, ECG, GPS, LoRaWAN, Total };

struct ResultadoInicializacao {
  const char* sensor;
  const char* resultado;
};

constexpr uint8_t TOTAL_TESTES_INICIALIZACAO =
    static_cast<uint8_t>(TesteInicializacao::Total);
ResultadoInicializacao filaInicializacao[TOTAL_TESTES_INICIALIZACAO];
bool testeResolvido[TOTAL_TESTES_INICIALIZACAO] = {};
uint8_t inicioFilaInicializacao = 0;
uint8_t quantidadeFilaInicializacao = 0;
ResultadoInicializacao resultadoVisivel = {nullptr, nullptr};
bool temResultadoVisivel = false;
uint32_t resultadoVisivelDesde = 0;
bool prazoInicializacaoTerminado = false;

constexpr const char* NOMES_TESTES_INICIALIZACAO[] = {
    "Acelerometro", "ECG", "GPS", "Comunicacao"};

/**
 * @brief Enfileira uma única conclusão de verificação inicial.
 * @param teste Identificador do sensor/serviço verificado.
 * @param ok true quando o critério de arranque foi satisfeito.
 * @return nenhum; conclusões repetidas são ignoradas.
 * @details Guarda o resultado pela ordem de conclusão e evita duplicados.
 * @note Chamado pelo gestor principal, não pelas tarefas de sensores.
 */
void registarResultadoInicializacao(TesteInicializacao teste, bool ok) {
  uint8_t indice = static_cast<uint8_t>(teste);
  if (indice >= TOTAL_TESTES_INICIALIZACAO || testeResolvido[indice]) {
    return;
  }

  testeResolvido[indice] = true;
  uint8_t posicao = (inicioFilaInicializacao + quantidadeFilaInicializacao) %
                    TOTAL_TESTES_INICIALIZACAO;
  filaInicializacao[posicao] = {
      NOMES_TESTES_INICIALIZACAO[indice], ok ? "OK" : "PENDENTE"};
  ++quantidadeFilaInicializacao;
  logSeguro("Inicializacao %s: %s\n", NOMES_TESTES_INICIALIZACAO[indice],
                ok ? "OK" : "PENDENTE");
}

bool todosTestesInicializacaoResolvidos() {
  for (uint8_t indice = 0; indice < TOTAL_TESTES_INICIALIZACAO; ++indice) {
    if (!testeResolvido[indice]) {
      return false;
    }
  }
  return true;
}

/**
 * @brief Atualiza verificações, prazo global e fila visual de arranque.
 * @param agora Instante monotónico atual em milissegundos.
 * @return nenhum.
 * @details Cada verificação é observada em paralelo. Ao fim de 30 segundos, os testes
 * sem confirmação passam a PENDENTE. A aplicação só entra no modo normal depois de
 * apresentar os resultados já enfileirados durante dois segundos cada.
 * @note Chamado por atualizar() enquanto a inicialização está ativa.
 */
void atualizarInicializacao(uint32_t agora) {
  if (!testeResolvido[static_cast<uint8_t>(TesteInicializacao::Acelerometro)] &&
      acelerometro::obterLeitura().validado) {
    registarResultadoInicializacao(TesteInicializacao::Acelerometro, true);
  }

  LeituraEcg coracao = ecg::obterLeitura();
  if (coracao.sinalValido && coracao.bpmValido && coracao.bpm > 0) {
    registarResultadoInicializacao(TesteInicializacao::ECG, true);
  }

  LeituraGps posicao = sensorGps::obterLeitura();
  if (posicao.posicaoValida && posicao.idadeFixMs <= configuracao::IDADE_MAXIMA_GPS_MS) {
    registarResultadoInicializacao(TesteInicializacao::GPS, true);
  }

  if (lorawan::comunicacaoConfirmada()) {
    registarResultadoInicializacao(TesteInicializacao::LoRaWAN, true);
  }

  if (!prazoInicializacaoTerminado &&
      agora - ativadoEm >= configuracao::LIMITE_TESTES_INICIALIZACAO_MS) {
    prazoInicializacaoTerminado = true;
    for (uint8_t indice = 0; indice < TOTAL_TESTES_INICIALIZACAO; ++indice) {
      registarResultadoInicializacao(static_cast<TesteInicializacao>(indice), false);
    }
  }

  if (temResultadoVisivel &&
      agora - resultadoVisivelDesde >= configuracao::DURACAO_RESULTADO_INICIAL_MS) {
    temResultadoVisivel = false;
    resultadoVisivel = {nullptr, nullptr};
  }

  uint32_t tempoAteResultados = configuracao::DURACAO_LOGO_INICIAL_MS +
                                configuracao::DURACAO_TEXTO_INICIALIZAR_MS;
  if (agora - ativadoEm >= tempoAteResultados && !temResultadoVisivel &&
      quantidadeFilaInicializacao > 0) {
    resultadoVisivel = filaInicializacao[inicioFilaInicializacao];
    inicioFilaInicializacao = (inicioFilaInicializacao + 1) % TOTAL_TESTES_INICIALIZACAO;
    --quantidadeFilaInicializacao;
    resultadoVisivelDesde = agora;
    temResultadoVisivel = true;
  }

  if (todosTestesInicializacaoResolvidos() && !temResultadoVisivel &&
      quantidadeFilaInicializacao == 0 &&
      agora - ativadoEm >= tempoAteResultados &&
      agora - ativadoEm >= configuracao::INICIALIZACAO_ECG_MS) {
    modo = Modo::Normal;
    Serial.println("Verificacao inicial concluida; monitorizacao ativa");
  }
}

/**
 * @brief Reserva e persiste o próximo identificador de evento.
 * @param nenhum.
 * @return Identificador não nulo, incrementado a partir do valor guardado na NVS ou
 * gerado aleatoriamente se a NVS não estiver disponível.
 * @details Abre o namespace guardian, incrementa a chave event, evita o valor zero,
 * grava e fecha a NVS. Se a abertura/gravação falhar, emite diagnóstico e usa esp_random()
 * como alternativa; se o aleatório for zero, devolve 1.
 * @note Usada ao criar SOS manual ou suspeita automática; implementação privada do
 * módulo eventos.
 */
uint32_t proximoIdentificador() {
  Preferences preferenciasEvento;
  if (preferenciasEvento.begin("guardian", false)) {
    uint32_t anterior = preferenciasEvento.getUInt("event", 0);
    uint32_t seguinte = anterior + 1;
    if (!seguinte) {
      seguinte = 1;
    }

    bool guardado = preferenciasEvento.putUInt("event", seguinte) == sizeof(seguinte);
    preferenciasEvento.end();
    if (guardado) {
      return seguinte;
    }
  }

  Serial.println("Event ID NVS failed; random fallback");
  uint32_t alternativa = esp_random();
  return alternativa ? alternativa : 1;
}

/**
 * @brief Constrói um evento e captura os dados GPS atuais.
 * @param tipo Categoria transmitida no FPort 3.
 * @param motivo Causa codificada (nenhuma, queda, alteração cardíaca ou ambas).
 * @param identificador ID persistente do evento; pode ser zero para heartbeat.
 * @param agora Instante do ciclo; a captura final usa millis() depois de copiar o GPS.
 * @return Evento preenchido com tipo, causa, ID, instante, leitura GPS e hora UTC válida
 * (ou zero quando a hora não é válida).
 * @details Inicializa a estrutura, copia a leitura GPS coerente do módulo e associa a
 * hora UTC apenas se o GPS a marcou válida.
 * @note Chamado pelo gestor de eventos para SOS, alarmes, cancelamentos e heartbeat.
 */
Evento criarEvento(TipoEvento tipo, Causa motivo, uint32_t identificador, uint32_t /*agora*/) {
  Evento evento;
  evento.tipo = tipo;
  evento.causa = motivo;
  evento.identificador = identificador;
  evento.gps = sensorGps::obterLeitura();
  // Capturar o relogio DEPOIS do snapshot; nao usar o inicio antigo do loop.
  evento.ocorreuMs = millis();
  evento.instanteUtc = evento.gps.horaValida ? evento.gps.instanteUtc : 0;
  return evento;
}

/**
 * @brief Tenta colocar o evento na fila LoRaWAN e conserva-o se a fila estiver cheia.
 * @param evento Evento a copiar para a fila de transmissão.
 * @return nenhum.
 * @details Retry local de cancelamento/heartbeat, sem substituir prioridade superior.
 * SOS/alarmes e confirmacoes usam exclusivamente a outbox duravel, servida em separado.
 * @note Usada por ativarAlarme() e atualizar(); não confirma transmissão nem receção TTN.
 */
void colocarNaFila(const Evento& evento) {
  exigirProprietario();
  if (lorawan::enfileirar(evento)) return;
  // Os eventos duraveis sao servidos diretamente a partir de registro, sem este slot.
  if (!temNaoEnviado || entregas::classe(evento.tipo) < entregas::classe(naoEnviado.tipo)) {
    if (temNaoEnviado) ++descartesLocais;
    naoEnviado = evento;
    temNaoEnviado = true;
  } else {
    ++descartesLocais;
  }
  logSeguro("Event queue full; local discards=%lu\n", (unsigned long)descartesLocais);
}

void publicarIdReset() {
  idResetPublicado.store(registro.ativa ? entregas::lerU32(registro.alarme, 4) :
                        entregas::lerU32(registro.ultimaConfirmacao, 4));
}

void servirEntregas(uint32_t agora) {
  if (persistenciaPendente && agora - ultimaPersistencia >= 1000) persistirRegistro();
  if (registro.ativa && registro.porEntregar && !alarmeEmFila)
    alarmeEmFila = lorawan::enfileirar(entregas::recuperar(registro.alarme, millis()));
  for (size_t i = 0; i < registro.pendentes.size(); ++i) {
    const auto& carga = registro.pendentes[i];
    const uint32_t id = entregas::lerU32(carga, 4);
    // Nao confirmar uma reposicao antes de a rede receber o alarme correspondente.
    const bool aguardaAlarme = carga[1] == (uint8_t)TipoEvento::ConfirmacaoResetNormal &&
        (registro.procurar(TipoEvento::SosManual, id) >= 0 ||
         registro.procurar(TipoEvento::AlarmeAutomatico, id) >= 0);
    if (carga[0] && !pendentesEmFila[i] && !aguardaAlarme)
      pendentesEmFila[i] = lorawan::enfileirar(entregas::recuperar(carga, millis()));
  }
}

void tratarConfirmacoes() {
  EntregaConfirmada entrega;
  bool mudou = false;
  while (xQueueReceive(confirmacoes, &entrega, 0) == pdTRUE) {
    if (registro.ativa && entregas::corresponde(registro.alarme, entrega.tipo, entrega.id)) {
      registro.porEntregar = 0;
      alarmeEmFila = false;
      mudou = true;
    }
    const int indice = registro.procurar(entrega.tipo, entrega.id);
    if (indice >= 0) {
      registro.pendentes[indice] = {};
      pendentesEmFila[indice] = false;
      mudou = true;
    }
  }
  // So o proprietario modifica NVS e o estado de entrega da aplicacao.
  if (mudou) persistirRegistro();
}

/**
 * @brief Entra em Alarme, inicia SOS sonoro e agenda o evento LoRaWAN.
 * @param tipo Tipo de evento manual ou automático.
 * @param identificador ID do evento que será mantido durante a emergência.
 * @param agora Instante monotónico atual em milissegundos.
 * @return nenhum.
 * @details Atualiza o modo global, inicia o padrão Morse/alarme e cria um evento usando
 * a causa global atual; depois encaminha o evento para a fila e escreve um diagnóstico.
 * @note Chamado quando a suspeita automática expira ou quando é detetado SOS manual.
 */
void ativarAlarme(TipoEvento tipo, uint32_t identificador, uint32_t agora) {
  cancelamentoVisivel = false;
  modo = Modo::Alarme;
  acelerometro::definirAtivo(false);
  lorawan::definirEmergencia(true);
  registro.ativa = 1;
  registro.porEntregar = 1;
  registro.alarme = entregas::capturar(criarEvento(tipo, causa, identificador, agora));
  alarmeEmFila = false;
  persistirRegistro();
  publicarIdReset();
  avisador::avisarEmergencia(millis());
  servirEntregas(millis());
  logSeguro("Alarm type=%u id=%lu\n", (unsigned)tipo, (unsigned long)identificador);
}

}  // namespace

namespace eventos {

/**
 * @brief Inicializa a máquina de eventos e todos os módulos do wearable.
 * @param opcoes Configuração da persistência de emergência e do diagnóstico de uplink.
 * @return nenhum; falhas de arranque são registadas no estado e na consola.
 * @details Inicia botao e buzzer; uma falha ADC nao impede o radio/SOS. Marca o instante
 * inicial e inicia acelerómetro, ECG, GPS e LoRaWAN. Regista falhas de criação de tarefas,
 * define estado Inicializar e informa que o período inicial ECG está em curso.
 * @note Chamada uma vez por setup(); o período de inicialização continua a analisar ECG.
 */
void iniciar(const Opcoes& opcoes) {
  proprietario = xTaskGetCurrentTaskHandle();
  opcoesAtuais = opcoes;
  pedidosReset = xQueueCreateStatic(1, sizeof(uint32_t), memoriaPedidosReset, &controlePedidosReset);
  confirmacoes = xQueueCreateStatic(16, sizeof(EntregaConfirmada), memoriaConfirmacoes, &controleConfirmacoes);
  configASSERT(pedidosReset && confirmacoes);
  botao::iniciar();
  avisador::iniciar();
  cancelamentoVisivel = false;

  inicioFilaInicializacao = 0;
  quantidadeFilaInicializacao = 0;
  temResultadoVisivel = false;
  prazoInicializacaoTerminado = false;
  for (uint8_t indice = 0; indice < TOTAL_TESTES_INICIALIZACAO; ++indice) {
    testeResolvido[indice] = false;
  }

  // Falha analogica degrada sensores, nunca o radio nem o SOS manual.
  if (!mutexAdcSensores) Serial.println("ADC unavailable; manual SOS remains active");
  ativadoEm = ultimoSinalPeriodico = millis();
  Preferences estadoEmergencia;
  if (estadoEmergencia.begin(opcoesAtuais.espacoEmergencia, false)) {
    if (estadoEmergencia.isKey("delivery_v1")) {
      registroLegivel = estadoEmergencia.getBytesLength("delivery_v1") == sizeof(registro) &&
          estadoEmergencia.getBytes("delivery_v1", &registro, sizeof(registro)) == sizeof(registro) &&
          registro.valido();
      if (!registroLegivel) {
        registro = {};
        Serial.println("Emergency NVS invalid; refusing overwrite/reset; manual SOS remains available");
      }
    } else if (estadoEmergencia.getBool("emergency", false)) {
      // Migracao do latch legado. Sem ACK historico, reenviar e deixar o backend deduplicar.
      uint32_t id = estadoEmergencia.getUInt("emergency_id", 0);
      Causa motivo = (Causa)estadoEmergencia.getUChar("emergency_cause", 0);
      if ((uint8_t)motivo > 3) motivo = Causa::Nenhuma;
      if (!id) id = proximoIdentificador();
      registro.ativa = registro.porEntregar = 1;
      registro.alarme = entregas::capturar(criarEvento(motivo == Causa::Nenhuma ?
          TipoEvento::SosManual : TipoEvento::AlarmeAutomatico, motivo, id, millis()));
      persistenciaPendente = true;
    }
    estadoEmergencia.end();
  } else {
    registroLegivel = false;  // Nao substituir estado anterior que nao pudemos ler.
    persistenciaPendente = true;
    Serial.println("Emergency NVS unavailable; runtime monitoring remains active");
  }
  const bool emergenciaPersistida = registro.ativa;
  bool acelerometroOk = acelerometro::iniciar();
  bool ecgOk = ecg::iniciar();
  bool gpsOk = sensorGps::iniciar();
  bool redeOk = lorawan::iniciar(opcoesAtuais.diagnosticoUplink);

  if (!acelerometroOk) {
    registarResultadoInicializacao(TesteInicializacao::Acelerometro, false);
  }
  if (!ecgOk) {
    registarResultadoInicializacao(TesteInicializacao::ECG, false);
  }
  if (!gpsOk) {
    registarResultadoInicializacao(TesteInicializacao::GPS, false);
  }
  if (!redeOk) {
    registarResultadoInicializacao(TesteInicializacao::LoRaWAN, false);
  }

  if (!acelerometroOk || !ecgOk || !gpsOk || !redeOk) {
    logSeguro("Falha tarefa ACC=%d ECG=%d GPS=%d TTN=%d\n",
                  acelerometroOk, ecgOk, gpsOk, redeOk);
  }
  if (emergenciaPersistida) {
    identificadorAtivo = entregas::lerU32(registro.alarme, 4);
    causa = (Causa)registro.alarme[2];
    modo = Modo::Alarme;
    acelerometro::definirAtivo(false);
    lorawan::definirEmergencia(true);
    avisador::avisarEmergencia(millis());
    logSeguro("Emergency restored id=%lu; awaiting RESET_NORMAL\n",
                  (unsigned long)identificadorAtivo);
  } else {
    modo = Modo::Inicializar;
    Serial.println("Verificacoes iniciais iniciadas; prazo maximo 30 s");
  }
  publicarIdReset();
  servirEntregas(millis());
  if (redeOk) {
    // O primeiro uplink permite à rede enviar downlinks após um novo join em Classe C.
    Evento sondaComunicacao = criarEvento(TipoEvento::SinalPeriodico, Causa::Nenhuma,
                                          0, millis());
    sondaComunicacao.verificarComunicacao = true;
    colocarNaFila(sondaComunicacao);
  }
}

EstadoEcran obterEstadoEcran(uint32_t agora) {
  exigirProprietario();
  EstadoEcran estado;
  switch (modo) {
    case Modo::Inicializar:
      estado.tipo = Ecran::Inicializacao;
      break;
    case Modo::Normal:
      estado.tipo = cancelamentoVisivel ? Ecran::EmergenciaCancelada : Ecran::Normal;
      break;
    case Modo::Suspeita: {
      estado.tipo = Ecran::Suspeita;
      estado.causa = causa;
      const uint32_t decorrido = agora - suspeitaEm;
      if (decorrido < configuracao::JANELA_CANCELAMENTO_MS) {
        const uint32_t restante = configuracao::JANELA_CANCELAMENTO_MS - decorrido;
        estado.segundosRestantes = (restante + 999) / 1000;
      }
      break;
    }
    case Modo::Alarme:
      estado.tipo = Ecran::EmergenciaAtiva;
      break;
    case Modo::Falha:
      estado.tipo = Ecran::Falha;
      break;
  }
  return estado;
}

/**
 * @brief Obtém a apresentação atual da fase inicial para o OLED.
 * @param nenhum.
 * @return Estado com animação ou resultado em exibição.
 * @details Os resultados permanecem visíveis dois segundos e seguem a ordem de conclusão.
 * @note Chamado pelo loop principal.
 */
EstadoEcranInicializacao obterEstadoEcranInicializacao() {
  exigirProprietario();
  EstadoEcranInicializacao estado;
  uint32_t decorrido = millis() - ativadoEm;
  if (decorrido < configuracao::DURACAO_LOGO_INICIAL_MS) {
    estado.etapa = EtapaEcranInicializacao::Logo;
    uint32_t fadeMs = configuracao::DURACAO_LOGO_INICIAL_MS / 3;
    uint32_t fadeFim = fadeMs + fadeMs / 2;
    if (decorrido < fadeMs) {
      estado.brilhoLogo = (uint8_t)(decorrido * 255 / fadeMs);
    } else if (decorrido < fadeFim) {
      estado.brilhoLogo = 255;
    } else {
      estado.brilhoLogo = (uint8_t)((configuracao::DURACAO_LOGO_INICIAL_MS - decorrido) *
                                    255 / (configuracao::DURACAO_LOGO_INICIAL_MS - fadeFim));
    }
  } else if (decorrido < configuracao::DURACAO_LOGO_INICIAL_MS +
                           configuracao::DURACAO_TEXTO_INICIALIZAR_MS) {
    estado.etapa = EtapaEcranInicializacao::TextoInicializar;
  } else {
    estado.etapa = EtapaEcranInicializacao::Resultados;
  }
  estado.quadroAnimacao = (decorrido / configuracao::PERIODO_ANIMACAO_INICIAL_MS) % 8;
  if (estado.etapa == EtapaEcranInicializacao::Resultados && temResultadoVisivel) {
    estado.sensor = resultadoVisivel.sensor;
    estado.resultado = resultadoVisivel.resultado;
  }
  return estado;
}

/**
 * @brief Avança o gestor de eventos e aplica as regras de botão/alarmes.
 * @param agora Instante monotónico atual em ms, fornecido por loop().
 * @param periodoSinalMs Intervalo do heartbeat, ou zero para o suspender.
 * @return nenhum.
 * @details Atualiza botão e buzzer, tenta reenviar uma cópia local pendente e consome
 * pedidos SOS/queda/alteração cardíaca. Em Inicializar espera o intervalo ECG; em Normal
 * uma deteção automática entra em Suspeita e abre janela de cancelamento; pressão iniciada
 * dentro da janela e mantida pelo tempo configurado gera cancelamento; caso contrário a
 * suspeita torna-se alarme. Também cria heartbeats no período configurado.
 * @note Executada apenas pelo loopTask; a persistencia NVS e sincrona.
 */
static bool reporEmergencia(bool confirmarPelaRede, uint32_t idEsperado);

void atualizar(uint32_t agora, uint32_t periodoSinalMs) {
  exigirProprietario();
  tratarConfirmacoes();
  uint32_t idPedido;
  if (xQueueReceive(pedidosReset, &idPedido, 0) == pdTRUE) {
    pedidoResetPendente = idPedido;
    tentouReset = false;
  }
  if (pedidoResetPendente && (!tentouReset || millis() - ultimaTentativaReset >= 1000)) {
    tentouReset = true;
    ultimaTentativaReset = millis();
    if (pedidoResetPendente != idResetPublicado.load() ||
        reporEmergencia(true, pedidoResetPendente)) pedidoResetPendente = 0;
  }
  agora = millis();
  botao::atualizar(agora);
  avisador::atualizar(agora);

  if (cancelamentoVisivel && agora - cancelamentoEm >= configuracao::DURACAO_ECRA_CANCELAMENTO_MS) {
    cancelamentoVisivel = false;
  }

  if (temNaoEnviado && lorawan::enfileirar(naoEnviado)) {
    temNaoEnviado = false;
  }

  bool sos = botao::consumirSos();
  if (sos && (modo == Modo::Normal || modo == Modo::Inicializar || modo == Modo::Falha)) {
    identificadorAtivo = proximoIdentificador();
    causa = Causa::Nenhuma;
    ativarAlarme(TipoEvento::SosManual, identificadorAtivo, agora);
  } else if (sos && modo == Modo::Suspeita) {
    causa = Causa::Nenhuma;
    ativarAlarme(TipoEvento::SosManual, identificadorAtivo, agora);
  }

  bool queda = acelerometro::consumirQueda();
  bool coracao = ecg::consumirAlteracaoCardiaca();

  if (modo == Modo::Inicializar) {
    quedaInicialPendente |= queda;
    coracaoInicialPendente |= coracao;
    atualizarInicializacao(agora);
  }
  if (modo == Modo::Normal) {
    queda |= quedaInicialPendente;
    coracao |= coracaoInicialPendente;
    quedaInicialPendente = coracaoInicialPendente = false;
  } else if (modo == Modo::Alarme) {
    quedaInicialPendente = coracaoInicialPendente = false;
  }

  if ((modo == Modo::Normal || modo == Modo::Falha) && (queda || coracao)) {
    causa = (queda && coracao) ? Causa::Ambas
                           : queda ? Causa::Queda : Causa::Cardiaca;
    identificadorAtivo = proximoIdentificador();
    suspeitaEm = agora;
    cancelamentoVisivel = false;
    modo = Modo::Suspeita;
    avisador::avisarSuspeita(agora);
    logSeguro("Suspeita id=%lu causa=%u\n",
                  (unsigned long)identificadorAtivo, (unsigned)causa);
  }

  if (modo == Modo::Suspeita) {
    causa = (Causa)((uint8_t)causa | (queda ? 1 : 0) | (coracao ? 2 : 0));
    uint32_t limite = suspeitaEm + configuracao::JANELA_CANCELAMENTO_MS;
    bool inicio = botao::cancelamentoIniciadoNaJanela(suspeitaEm, limite);

    if (inicio && botao::cancelamentoConcluido(agora)) {
      avisador::silenciar();
      Evento evento = criarEvento(TipoEvento::Cancelamento, causa, identificadorAtivo, agora);
      evento.segundosAteCancelamento =
          min((uint32_t)255, (agora - suspeitaEm + 500) / 1000);
      colocarNaFila(evento);
      cancelamentoEm = millis();
      cancelamentoVisivel = true;
      modo = Modo::Normal;
      logSeguro("Suspeita cancelada id=%lu\n", (unsigned long)identificadorAtivo);
    } else if ((int32_t)(agora - limite) >= 0 && !inicio) {
      ativarAlarme(TipoEvento::AlarmeAutomatico, identificadorAtivo, agora);
    }
  }

  if (periodoSinalMs && modo != Modo::Alarme && agora - ultimoSinalPeriodico >= periodoSinalMs) {
    ultimoSinalPeriodico = agora;
    colocarNaFila(criarEvento(TipoEvento::SinalPeriodico, Causa::Nenhuma, 0, agora));
  }
  servirEntregas(millis());
}

static bool reporEmergencia(bool confirmarPelaRede, uint32_t idEsperado) {
  exigirProprietario();
  const bool ativa = modo == Modo::Alarme;
  const uint32_t id = ativa ? identificadorAtivo : entregas::lerU32(registro.ultimaConfirmacao, 4);
  if (!id || id != idEsperado || (!ativa && !confirmarPelaRede)) return false;

  auto seguinte = registro;
  auto emFila = pendentesEmFila;
  if (ativa && registro.porEntregar) {
    int indice = seguinte.adicionar(registro.alarme);
    if (indice < 0) {
      ++reposicoesRetidas;
      Serial.println("RESET_NORMAL deferred: durable outbox full; emergency preserved");
      return false;
    }
    emFila[indice] = alarmeEmFila;
  }
  if (confirmarPelaRede) {
    const auto carga = ativa ? entregas::capturar(criarEvento(
        TipoEvento::ConfirmacaoResetNormal, Causa::Nenhuma, id, millis())) : registro.ultimaConfirmacao;
    const int existente = registro.procurar(TipoEvento::ConfirmacaoResetNormal, id);
    const int indice = seguinte.adicionar(carga);
    if (indice < 0) {
      ++reposicoesRetidas;
      Serial.println("RESET_NORMAL deferred: no durable confirmation slot");
      return false;
    }
    if (existente < 0) emFila[indice] = false;
    seguinte.ultimaConfirmacao = carga;
  }
  seguinte.ativa = seguinte.porEntregar = 0;
  // Uma unica escrita atomica confirma a reposicao E conserva as entregas pendentes.
  if (!guardarRegistro(seguinte)) {
    Serial.println("RESET_NORMAL ignored: cannot persist normal state and confirmation");
    return false;
  }
  registro = seguinte;
  pendentesEmFila = emFila;
  alarmeEmFila = false;
  persistenciaPendente = false;
  if (ativa) {
    causa = Causa::Nenhuma;
    ultimoSinalPeriodico = millis();
    avisador::silenciar();
    acelerometro::definirAtivo(true);
    lorawan::definirEmergencia(false);
    modo = Modo::Normal;
    cancelamentoVisivel = false;
    quedaInicialPendente = coracaoInicialPendente = false;
  }
  publicarIdReset();
  servirEntregas(millis());
  Serial.println("RESET_NORMAL applied by owner; confirmation retained until network ACK");
  return true;
}

bool comandoResetNormalRecebido() {
  const uint32_t id = idResetPublicado.load();
  // Coalescer duplicados; guardar a geracao observada evita repor outro alarme no loop.
  return pedidosReset && id && xQueueOverwrite(pedidosReset, &id) == pdPASS;
}

bool notificarEntregaConfirmada(TipoEvento tipo, uint32_t id) {
  const EntregaConfirmada entrega{tipo, id};
  return confirmacoes && xQueueSend(confirmacoes, &entrega, 0) == pdPASS;
}

uint32_t totalDescartesLocais() { exigirProprietario(); return descartesLocais; }
uint32_t totalReposicoesRetidas() { exigirProprietario(); return reposicoesRetidas; }

bool lerComandoResetSerie() {
  exigirProprietario();
  constexpr char comando[] = "RESET_NORMAL";
  static char linha[sizeof(comando)];
  static size_t comprimento = 0;
  bool reposto = false;

  while (Serial.available() > 0) {
    const int caracter = Serial.read();
    if (caracter < 0) break;
    if (caracter == '\r' || caracter == '\n') {
      if (comprimento == sizeof(comando) - 1 &&
          std::memcmp(linha, comando, comprimento) == 0) {
        if (reporEmergencia(false, identificadorAtivo)) {
          reposto = true;
          Serial.println("RESET_NORMAL local: monitorizacao normal retomada.");
        } else {
          Serial.println("RESET_NORMAL local: sem emergencia ativa ou falha na NVS.");
        }
      }
      comprimento = 0;
    } else if (comprimento < sizeof(linha)) {
      // Reserva-se um byte para distinguir uma linha maior de um comando exato.
      linha[comprimento++] = static_cast<char>(caracter);
    }
  }
  return reposto;
}

}  // namespace eventos
