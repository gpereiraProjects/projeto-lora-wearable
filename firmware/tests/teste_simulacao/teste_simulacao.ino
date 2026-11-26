#include "../../wearable/src/headers/adc_lock.h"
#include "../../wearable/src/headers/ecg.h"
#include "../../wearable/src/headers/events.h"
#include "../../wearable/src/headers/lorawan.h"

#include "sensores_simulados.h"

#include <cstring>

namespace {

constexpr uint32_t PERIODO_SORTEIO_MS = 90000;
constexpr uint32_t PERIODO_HEARTBEAT_MS = 60000;
static_assert(PERIODO_SORTEIO_MS > 0 && PERIODO_HEARTBEAT_MS > 0);

bool aContarParaSorteio = false;
uint32_t ultimoSorteioEm = 0;
uint32_t ciclos = 0;
bool sessaoVista = false;
uint32_t sessaoDesde = 0;

constexpr char COMANDO_RESET_NORMAL[] = "RESET_NORMAL";
char comandoSerie[sizeof(COMANDO_RESET_NORMAL)];
size_t tamanhoComando = 0;

void lerComandoSerie() {
  while (Serial.available() > 0) {
    const char caracter = static_cast<char>(Serial.read());
    if (caracter == '\r' || caracter == '\n') {
      if (tamanhoComando == sizeof(COMANDO_RESET_NORMAL) - 1 &&
          std::memcmp(comandoSerie, COMANDO_RESET_NORMAL, tamanhoComando) == 0) {
        if (eventos::reporEmergenciaLocalmente()) {
          aContarParaSorteio = false;
          Serial.println("[SIM] RESET_NORMAL local: monitorizacao normal retomada.");
        } else {
          Serial.println("[SIM] RESET_NORMAL local: sem emergencia ativa ou falha na NVS.");
        }
      }
      tamanhoComando = 0;
    } else if (tamanhoComando < sizeof(comandoSerie)) {
      comandoSerie[tamanhoComando++] = caracter;
    }
  }
}

}  // namespace

void setup() {
  Serial.begin(115200);
  Serial.println("[SIM] GPS, ECG e acelerometro ficticios. Botao, buzzer e radio reais.");
  Serial.println("[SIM] Envie RESET_NORMAL com fim de linha para repor a emergencia por USB.");
  Serial.printf("[SIM] Sorteio a cada %lu ms (20%% queda, 20%% cardiaca, 60%% normal). "
                "Heartbeat de teste: %lu ms.\n",
                (unsigned long)PERIODO_SORTEIO_MS, (unsigned long)PERIODO_HEARTBEAT_MS);

  // O gestor partilhado verifica o mutex durante o arranque.
  iniciarMutexAdc();
  eventos::Opcoes opcoes;
  opcoes.espacoEmergencia = "guardian_sim";
  opcoes.diagnosticoUplink = true;
  eventos::iniciar(opcoes);
}

void loop() {
  lerComandoSerie();
  const uint32_t agora = millis();
  const bool ligado = lorawan::ligadoARede();
  if (ligado && !sessaoVista) {
    sessaoVista = true;
    sessaoDesde = agora;
  }

  const bool podeSortear = ligado && eventos::obterEstadoEcran(agora).tipo == eventos::Ecran::Normal;
  if (!podeSortear) {
    aContarParaSorteio = false;
  } else if (!aContarParaSorteio) {
    sensoresSimulados::definirCenario(Causa::Nenhuma);
    ultimoSorteioEm = agora;
    aContarParaSorteio = true;
  } else if (agora - ultimoSorteioEm >= PERIODO_SORTEIO_MS) {
    ultimoSorteioEm = agora;
    const long sorteio = random(100);
    Causa causa = Causa::Nenhuma;
    const char* nome = "normal";
    if (sorteio < 20) {
      causa = Causa::Queda;
      nome = "queda";
    } else if (sorteio < 40) {
      causa = Causa::Cardiaca;
      nome = "irregularidade cardiaca";
    }

    sensoresSimulados::definirCenario(causa);
    Serial.printf("[SIM] ciclo=%lu cenario=%s bpm=%u\n", (unsigned long)++ciclos,
                  nome, (unsigned)ecg::obterLeitura().bpm);
  }

  // Dá à sonda de arranque tempo para sair da fila depois da adesão à rede.
  const bool usarPeriodoDeTeste = ligado && agora - sessaoDesde >= PERIODO_HEARTBEAT_MS;
  eventos::atualizar(agora, usarPeriodoDeTeste ? PERIODO_HEARTBEAT_MS : 0);
  delay(configuracao::PERIODO_CICLO_MS);
}
