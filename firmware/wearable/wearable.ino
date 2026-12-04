#include "src/headers/config.h"
#include "src/headers/types.h"
#include "src/headers/adc_lock.h"
#include "src/headers/events.h"
#include "src/headers/display.h"
#include "src/headers/ecg.h"
#include "src/headers/accelerometer.h"
#include "src/headers/gps.h"
#include "src/headers/lorawan.h"

/**
 * @brief Inicializa a consola, o OLED e os módulos do wearable.
 * @param nenhum.
 * @return nenhum; o resultado da criação de módulos é registado pelos próprios módulos.
 * @details Configura a consola USB a 115200 baud, a resolução ADC a 12 bits, inicia o
 * OLED e cria o mutex comum às leituras ADC. Depois chama eventos::iniciar(), que lança
 * as tarefas de sensores e LoRaWAN, e apresenta o ecrã inicial de calibração.
 * @note É executada uma vez pelo runtime Arduino após o arranque ou reset da ESP32.
 */
void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  ecra::iniciar();

  if (!iniciarMutexAdc()) {
    Serial.println("Falha no mutex ADC");
  }

  eventos::iniciar();
  Serial.println("Envie RESET_NORMAL com fim de linha para repor uma emergencia por USB.");
}

/**
 * @brief Atualiza a máquina de estados e as interfaces não bloqueantes do wearable.
 * @param nenhum.
 * @return nenhum.
 * @details Em cada ciclo lê o comando de reposição USB, chama eventos::atualizar() e atualiza o OLED no período
 * configurado e imprime, a cada período de diagnóstico, as diferenças dos contadores
 * dos sensores, a validade ECG/GPS e o estado LoRaWAN. Guarda os contadores atuais para
 * calcular a taxa no ciclo seguinte e termina com um atraso curto configurado.
 * @note É chamada repetidamente pelo runtime Arduino; as amostragens rápidas decorrem
 * em tarefas FreeRTOS independentes.
 */
void loop() {
  eventos::lerComandoResetSerie();
  uint32_t agora = millis();
  eventos::atualizar(agora);

  static uint32_t ultimaAtualizacaoEcra = 0;
  static uint32_t ultimoDiagnostico = 0;
  static bool primeiroEcran = true;
  static eventos::EstadoEcran ultimoEcran;
  static ecra::IndicadoresNormais indicadoresNormais;
  static eventos::EtapaEcranInicializacao ultimaEtapaInicializacao =
      eventos::EtapaEcranInicializacao::Logo;
  static const char* ultimoSensorInicializacao = nullptr;
  static const char* ultimoResultadoInicializacao = nullptr;
  static uint8_t ultimoBrilhoLogo = 0;
  static uint32_t amostrasEcgAnteriores = 0;
  static uint32_t amostrasAcelerometroAnteriores = 0;
  static uint32_t caracteresNmeaAnteriores = 0;
  static uint32_t checksumsPassadosAnteriores = 0;
  static uint32_t errosChecksumAnteriores = 0;
  static uint32_t frasesComFixAnteriores = 0;

  using eventos::Ecran;
  const eventos::EstadoEcran ecran = eventos::obterEstadoEcran(agora);
  const bool mudouEcra = primeiroEcran || ecran.tipo != ultimoEcran.tipo;
  if (ecran.tipo == Ecran::Inicializacao) {
    const auto estadoInicializacao = eventos::obterEstadoEcranInicializacao();
    bool mudouConteudo = mudouEcra ||
                         estadoInicializacao.etapa != ultimaEtapaInicializacao ||
                         estadoInicializacao.sensor != ultimoSensorInicializacao ||
                         estadoInicializacao.resultado != ultimoResultadoInicializacao;
    bool eLogo = estadoInicializacao.etapa == eventos::EtapaEcranInicializacao::Logo;
    bool eTextoInicializar =
        estadoInicializacao.etapa == eventos::EtapaEcranInicializacao::TextoInicializar;
    bool eAnimacao = !eLogo && estadoInicializacao.sensor == nullptr;
    bool deveDesenharLogo =
        eLogo && (mudouConteudo ||
                  (estadoInicializacao.brilhoLogo != ultimoBrilhoLogo &&
                   agora - ultimaAtualizacaoEcra >= configuracao::PERIODO_ANIMACAO_LOGO_MS));
    bool deveDesenharAnimacao =
        eAnimacao && (mudouConteudo || agora - ultimaAtualizacaoEcra >=
                                         configuracao::PERIODO_ANIMACAO_INICIAL_MS);
    if (deveDesenharLogo || mudouConteudo || deveDesenharAnimacao) {
      if (eLogo) {
        ecra::mostrarLogo(estadoInicializacao.brilhoLogo);
      } else if (eTextoInicializar || eAnimacao) {
        ecra::mostrarInicializacao(estadoInicializacao.quadroAnimacao);
      } else {
        ecra::mostrarResultadoInicializacao(estadoInicializacao.sensor,
                                            estadoInicializacao.resultado);
      }
      ultimaAtualizacaoEcra = agora;
      ultimaEtapaInicializacao = estadoInicializacao.etapa;
      ultimoSensorInicializacao = estadoInicializacao.sensor;
      ultimoResultadoInicializacao = estadoInicializacao.resultado;
      ultimoBrilhoLogo = estadoInicializacao.brilhoLogo;
    }
  } else if (ecran.tipo == Ecran::Suspeita) {
    if (mudouEcra || ecran.causa != ultimoEcran.causa ||
        ecran.segundosRestantes != ultimoEcran.segundosRestantes) {
      ecra::mostrarSuspeita(ecran.causa, ecran.segundosRestantes);
    }
  } else if (ecran.tipo == Ecran::EmergenciaAtiva || ecran.tipo == Ecran::EmergenciaCancelada) {
    if (mudouEcra) {
      ecra::mostrarEstadoEmergencia(ecran.tipo == Ecran::EmergenciaAtiva);
    }
  } else if (ecran.tipo == Ecran::Falha) {
    if (mudouEcra) {
      ecra::mostrarNormal({}, agora, true);
    }
  } else {
    if (mudouEcra || agora - ultimaAtualizacaoEcra >= configuracao::PERIODO_ECRA_MS) {
      ultimaAtualizacaoEcra = agora;
      const LeituraEcg coracao = ecg::obterLeitura();
      const LeituraAcelerometro aceleracao = acelerometro::obterLeitura();
      const LeituraGps posicao = sensorGps::obterLeitura();
      const uint32_t instanteLeitura = millis();
      const bool acelerometroRecente =
          aceleracao.amostras && instanteLeitura - aceleracao.ultimaAmostraMs < 100;
      indicadoresNormais.bpm = coracao.bpmValido ? coracao.bpm : 0;
      indicadoresNormais.acelerometroOk = aceleracao.validado && acelerometroRecente;
      for (uint16_t milivolts : aceleracao.eixosMv) {
        indicadoresNormais.acelerometroOk &=
            milivolts >= configuracao::MINIMO_EIXO_ACELEROMETRO_MV &&
            milivolts <= configuracao::MAXIMO_EIXO_ACELEROMETRO_MV;
      }
      indicadoresNormais.gpsOk = posicao.posicaoValida &&
          instanteLeitura - posicao.ultimoFixMs <= configuracao::IDADE_MAXIMA_GPS_MS;
      indicadoresNormais.loraOk = lorawan::comunicacaoConfirmada();
    }

    ecra::mostrarNormal(indicadoresNormais, agora, mudouEcra);
  }
  ultimoEcran = ecran;
  primeiroEcran = false;

  if (agora - ultimoDiagnostico >= configuracao::PERIODO_DIAGNOSTICO_MS) {
    uint32_t decorrido = ultimoDiagnostico
                            ? agora - ultimoDiagnostico
                            : configuracao::PERIODO_DIAGNOSTICO_MS;
    ultimoDiagnostico = agora;

    LeituraEcg coracao = ecg::obterLeitura();
    LeituraAcelerometro aceleracao = acelerometro::obterLeitura();
    LeituraGps posicao = sensorGps::obterLeitura();

    Serial.printf(
        "diag ecg_hz=%lu ecg_gaps=%lu bpm=%u acc_hz=%lu acc_gaps=%lu "
        "nmea_chars=%lu nmea_ok=%lu nmea_bad=%lu nmea_fix=%lu "
        "sats=%u sats_valid=%d hdop=%.1f gps_age_ms=%ld lat_e6=%ld lon_e6=%ld "
        "gps_fix=%d join=%d err=%d\n",
        (unsigned long)((coracao.amostras - amostrasEcgAnteriores) * 1000UL / decorrido),
        (unsigned long)coracao.lacunas, coracao.bpmValido ? coracao.bpm : 0,
        (unsigned long)((aceleracao.amostras - amostrasAcelerometroAnteriores) *
                        1000UL / decorrido),
        (unsigned long)aceleracao.lacunas,
        (unsigned long)(posicao.caracteresNmea - caracteresNmeaAnteriores),
        (unsigned long)(posicao.checksumsPassados - checksumsPassadosAnteriores),
        (unsigned long)(posicao.errosChecksum - errosChecksumAnteriores),
        (unsigned long)(posicao.frasesComFix - frasesComFixAnteriores),
        (unsigned)posicao.satelites, posicao.satelitesValidos ? 1 : 0,
        posicao.hdopValido ? posicao.hdop : 0.0f,
        (long)(posicao.posicaoValida ? posicao.idadeFixMs : -1),
        (long)posicao.latitudeE6, (long)posicao.longitudeE6,
        posicao.posicaoValida ? 1 : 0,
        lorawan::ligadoARede() ? 1 : 0, lorawan::ultimoErro());

    amostrasEcgAnteriores = coracao.amostras;
    amostrasAcelerometroAnteriores = aceleracao.amostras;
    caracteresNmeaAnteriores = posicao.caracteresNmea;
    checksumsPassadosAnteriores = posicao.checksumsPassados;
    errosChecksumAnteriores = posicao.errosChecksum;
    frasesComFixAnteriores = posicao.frasesComFix;
  }

  delay(configuracao::PERIODO_CICLO_MS);
}
