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
#include <esp_system.h>
#include <atomic>
#include <cstring>
#include <mutex>

namespace {

enum class Modo : uint8_t { Inicializar, Normal, Suspeita, Alarme, Falha };
std::atomic<Modo> modo{Modo::Inicializar};
eventos::Opcoes opcoesAtuais;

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
  Serial.printf("Inicializacao %s: %s\n", NOMES_TESTES_INICIALIZACAO[indice],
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
 * @param agora Instante monotónico em ms usado como instante local de ocorrência.
 * @return Evento preenchido com tipo, causa, ID, instante, leitura GPS e hora UTC válida
 * (ou zero quando a hora não é válida).
 * @details Inicializa a estrutura, copia a leitura GPS coerente do módulo e associa a
 * hora UTC apenas se o GPS a marcou válida.
 * @note Chamado pelo gestor de eventos para SOS, alarmes, cancelamentos e heartbeat.
 */
Evento criarEvento(TipoEvento tipo, Causa motivo, uint32_t identificador, uint32_t agora) {
  Evento evento;
  evento.tipo = tipo;
  evento.causa = motivo;
  evento.identificador = identificador;
  evento.ocorreuMs = agora;
  evento.gps = sensorGps::obterLeitura();
  evento.instanteUtc = evento.gps.horaValida ? evento.gps.instanteUtc : 0;
  return evento;
}

/**
 * @brief Tenta colocar o evento na fila LoRaWAN e conserva-o se a fila estiver cheia.
 * @param evento Evento a copiar para a fila de transmissão.
 * @return nenhum.
 * @details Delega a seleção de fila ao módulo LoRaWAN. Se não aceitar, mantém uma cópia
 * local; heartbeats novos podem ser descartados quando já existe heartbeat pendente,
 * enquanto um evento mais importante substitui essa cópia local.
 * @note Usada por ativarAlarme() e atualizar(); não confirma transmissão nem receção TTN.
 */
void colocarNaFila(const Evento& evento) {
  if (!lorawan::enfileirar(evento)) {
    if (temNaoEnviado && evento.tipo == TipoEvento::SinalPeriodico) {
      return;
    }
    naoEnviado = evento;
    temNaoEnviado = true;
    Serial.println("Event queue full; retrying locally");
  }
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
  Preferences estadoEmergencia;
  if (estadoEmergencia.begin(opcoesAtuais.espacoEmergencia, false)) {
    bool guardado = estadoEmergencia.putBool("emergency", true) == sizeof(bool);
    guardado &= estadoEmergencia.putUInt("emergency_id", identificador) == sizeof(identificador);
    guardado &= estadoEmergencia.putUChar("emergency_cause", (uint8_t)causa) == sizeof(uint8_t);
    estadoEmergencia.end();
    if (!guardado) Serial.println("Emergency latch NVS write failed");
  } else {
    Serial.println("Emergency latch NVS unavailable");
  }
  avisador::avisarEmergencia(agora);
  colocarNaFila(criarEvento(tipo, causa, identificador, agora));
  Serial.printf("Alarm type=%u id=%lu\n", (unsigned)tipo, (unsigned long)identificador);
}

}  // namespace

namespace eventos {

/**
 * @brief Inicializa a máquina de eventos e todos os módulos do wearable.
 * @param opcoes Configuração da persistência de emergência e do diagnóstico de uplink.
 * @return nenhum; falhas de arranque são registadas no estado e na consola.
 * @details Inicia botão e buzzer, exige o mutex ADC criado pelo setup(), marca o instante
 * inicial e inicia acelerómetro, ECG, GPS e LoRaWAN. Regista falhas de criação de tarefas,
 * define estado Inicializar e informa que o período inicial ECG está em curso.
 * @note Chamada uma vez por setup(); o período de inicialização continua a analisar ECG.
 */
void iniciar(const Opcoes& opcoes) {
  opcoesAtuais = opcoes;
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

  if (!mutexAdcSensores) {
    modo = Modo::Falha;
    Serial.println("ADC mutex indisponivel; monitorizacao parada");
    return;
  }

  ativadoEm = ultimoSinalPeriodico = millis();
  bool emergenciaPersistida = false;
  Preferences estadoEmergencia;
  if (estadoEmergencia.begin(opcoesAtuais.espacoEmergencia, true)) {
    emergenciaPersistida = estadoEmergencia.getBool("emergency", false);
    if (emergenciaPersistida) {
      identificadorAtivo = estadoEmergencia.getUInt("emergency_id", 0);
      causa = (Causa)estadoEmergencia.getUChar("emergency_cause", 0);
    }
    estadoEmergencia.end();
  }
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
    Serial.printf("Falha tarefa ACC=%d ECG=%d GPS=%d TTN=%d\n",
                  acelerometroOk, ecgOk, gpsOk, redeOk);
  }
  if (emergenciaPersistida) {
    modo = Modo::Alarme;
    acelerometro::definirAtivo(false);
    lorawan::definirEmergencia(true);
    avisador::avisarEmergencia(millis());
    Serial.printf("Emergency restored id=%lu; awaiting RESET_NORMAL\n",
                  (unsigned long)identificadorAtivo);
  } else {
    modo = Modo::Inicializar;
    Serial.println("Verificacoes iniciais iniciadas; prazo maximo 30 s");
  }
  if (redeOk) {
    // O primeiro uplink permite à rede enviar downlinks após um novo join em Classe C.
    Evento sondaComunicacao = criarEvento(TipoEvento::SinalPeriodico, Causa::Nenhuma,
                                          0, millis());
    sondaComunicacao.verificarComunicacao = true;
    colocarNaFila(sondaComunicacao);
  }
}

EstadoEcran obterEstadoEcran(uint32_t agora) {
  EstadoEcran estado;
  switch (modo.load()) {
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
 * @note Chamada repetidamente por loop(); toda a lógica de tempo usa millis() e não bloqueia.
 */
void atualizar(uint32_t agora, uint32_t periodoSinalMs) {
  botao::atualizar(agora);
  avisador::atualizar(agora);

  if (modo == Modo::Falha) {
    return;
  }

  if (cancelamentoVisivel && agora - cancelamentoEm >= configuracao::DURACAO_ECRA_CANCELAMENTO_MS) {
    cancelamentoVisivel = false;
  }

  if (temNaoEnviado && lorawan::enfileirar(naoEnviado)) {
    temNaoEnviado = false;
  }

  bool sos = botao::consumirSos();
  if (sos && (modo == Modo::Normal || modo == Modo::Inicializar)) {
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
    atualizarInicializacao(agora);
  }

  if (modo == Modo::Normal && (queda || coracao)) {
    causa = (queda && coracao) ? Causa::Ambas
                           : queda ? Causa::Queda : Causa::Cardiaca;
    identificadorAtivo = proximoIdentificador();
    suspeitaEm = agora;
    cancelamentoVisivel = false;
    modo = Modo::Suspeita;
    avisador::avisarSuspeita(agora);
    Serial.printf("Suspeita id=%lu causa=%u\n",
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
      Serial.printf("Suspeita cancelada id=%lu\n", (unsigned long)identificadorAtivo);
    } else if ((int32_t)(agora - limite) >= 0 && !inicio) {
      ativarAlarme(TipoEvento::AlarmeAutomatico, identificadorAtivo, agora);
    }
  }

  if (periodoSinalMs && modo != Modo::Alarme && agora - ultimoSinalPeriodico >= periodoSinalMs) {
    ultimoSinalPeriodico = agora;
    colocarNaFila(criarEvento(TipoEvento::SinalPeriodico, Causa::Nenhuma, 0, agora));
  }
}

static bool reporEmergencia(bool confirmarPelaRede) {
  // O comando USB e o downlink podem chegar a tarefas diferentes.
  static std::mutex mutexReposicao;
  const std::lock_guard<std::mutex> bloqueio(mutexReposicao);
  if (modo != Modo::Alarme) return false;

  Preferences estadoEmergencia;
  if (!estadoEmergencia.begin(opcoesAtuais.espacoEmergencia, false)) {
    Serial.println("RESET_NORMAL ignored: cannot open emergency NVS");
    return false;
  }
  bool persistido = estadoEmergencia.putBool("emergency", false) == sizeof(bool);
  estadoEmergencia.end();
  if (!persistido) {
    Serial.println("RESET_NORMAL ignored: cannot persist normal state");
    return false;
  }

  causa = Causa::Nenhuma;
  ultimoSinalPeriodico = millis();
  avisador::silenciar();
  acelerometro::definirAtivo(true);
  lorawan::definirEmergencia(false);
  if (confirmarPelaRede) {
    colocarNaFila(criarEvento(TipoEvento::ConfirmacaoResetNormal, Causa::Nenhuma,
                              identificadorAtivo, millis()));
  }
  modo = Modo::Normal;
  return true;
}

bool comandoResetNormalRecebido() {
  if (!reporEmergencia(true)) return false;
  Serial.println("RESET_NORMAL accepted; returning to Class A monitoring");
  return true;
}

bool lerComandoResetSerie() {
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
        if (reporEmergencia(false)) {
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
