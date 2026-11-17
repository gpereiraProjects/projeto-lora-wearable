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

namespace {

enum class Modo { Aguardar, Inicializar, Normal, Suspeita, Alarme };
Modo modo = Modo::Aguardar;

uint32_t ativadoEm = 0;
uint32_t ultimoSinalPeriodico = 0;
uint32_t suspeitaEm = 0;
uint32_t identificadorAtivo = 0;
Causa causa = Causa::Nenhuma;
Evento naoEnviado;
bool temNaoEnviado = false;

// Reserva um identificador de evento na NVS antes de o usar.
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

// Constrói um evento com a localização e hora disponíveis no instante atual.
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

// Enfileira um evento ou guarda uma única cópia local se a fila estiver cheia.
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

// Entra no estado de emergência, inicia o buzzer e cria o uplink.
void ativarAlarme(TipoEvento tipo, uint32_t identificador, uint32_t agora) {
  modo = Modo::Alarme;
  avisador::avisarEmergencia(agora);
  colocarNaFila(criarEvento(tipo, causa, identificador, agora));
  Serial.printf("Alarm type=%u id=%lu\n", (unsigned)tipo, (unsigned long)identificador);
}

}  // namespace

namespace eventos {

// Prepara o botão e o buzzer enquanto o wearable aguarda ativação.
void iniciar() {
  botao::iniciar();
  avisador::iniciar();
}

// Descreve o estado atual para apresentação no OLED.
const char* descricaoEstado() {
  switch (modo) {
    case Modo::Aguardar:
      return "Aguardar botao";
    case Modo::Inicializar:
      return "A verificar";
    case Modo::Normal:
      return "Monitorizacao ativa";
    case Modo::Suspeita:
      return "Suspeita: cancelar?";
    case Modo::Alarme:
      return "EMERGENCIA";
  }
  return "Estado desconhecido";
}

// Processa ativação, pedidos SOS, suspeitas, cancelamentos e heartbeats.
void atualizar(uint32_t agora) {
  botao::atualizar(agora);
  avisador::atualizar(agora);

  if (temNaoEnviado && lorawan::enfileirar(naoEnviado)) {
    temNaoEnviado = false;
  }

  if (modo == Modo::Aguardar) {
    if (!botao::consumirAtivacao()) {
      return;
    }
    if (!mutexAdcSensores) {
      Serial.println("ADC mutex indisponivel; ativacao recusada");
      return;
    }

    botao::definirAtivado(true);
    ativadoEm = ultimoSinalPeriodico = agora;
    bool acelerometroOk = acelerometro::iniciar();
    bool ecgOk = ecg::iniciar();
    bool gpsOk = sensorGps::iniciar();
    bool redeOk = lorawan::iniciar();

    if (!acelerometroOk || !ecgOk || !gpsOk || !redeOk) {
      Serial.printf("Falha tarefa ACC=%d ECG=%d GPS=%d TTN=%d\n",
                    acelerometroOk, ecgOk, gpsOk, redeOk);
    }
    modo = Modo::Inicializar;
    Serial.println("Ativado; diagnostico de sensores 10 s");
    return;
  }

  bool sos = botao::consumirSos();
  if (sos && (modo == Modo::Normal || modo == Modo::Inicializar)) {
    identificadorAtivo = proximoIdentificador();
    causa = Causa::Nenhuma;
    ativarAlarme(TipoEvento::SosManual, identificadorAtivo, agora);
  }

  bool queda = acelerometro::consumirQueda();
  bool coracao = ecg::consumirAlteracaoCardiaca();

  if (modo == Modo::Inicializar && agora - ativadoEm >= configuracao::INICIALIZACAO_ECG_MS) {
    modo = Modo::Normal;
  }

  if (modo == Modo::Normal && (queda || coracao)) {
    causa = (queda && coracao) ? Causa::Ambas
                           : queda ? Causa::Queda : Causa::Cardiaca;
    identificadorAtivo = proximoIdentificador();
    suspeitaEm = agora;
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
      modo = Modo::Normal;
      Serial.printf("Suspeita cancelada id=%lu\n", (unsigned long)identificadorAtivo);
    } else if ((int32_t)(agora - limite) >= 0 && !inicio) {
      ativarAlarme(TipoEvento::AlarmeAutomatico, identificadorAtivo, agora);
    }
  }

  if (agora - ultimoSinalPeriodico >= configuracao::PERIODO_SINAL_MS) {
    ultimoSinalPeriodico = agora;
    colocarNaFila(criarEvento(TipoEvento::SinalPeriodico, Causa::Nenhuma, 0, agora));
  }
}

}  // namespace eventos
