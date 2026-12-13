// Exercita as linhas emitidas pela tarefa real, incluindo sentinelas e extremos.
#include "../src/cpp/diagnostics.cpp"
#include <cfloat>
#include <iostream>
#include <string>
#include <vector>

namespace fall_ml {
Diagnostico obterDiagnostico() {
  Diagnostico d;
  d.iniciado = d.valido = d.positivo = true;
  d.probabilidade = 0.9f; d.picoG = 3.2f;
  d.amostrasJanela = 200;
  d.avaliacoes = d.positivos = d.descartesFila = d.reiniciosJanela = UINT32_MAX;
  d.tempoUltimoUs = d.tempoMaximoUs = UINT32_MAX;
  return d;
}
uint32_t margemPilha() { return UINT32_MAX; }
}

LeituraGps gpsTeste;
namespace ecg {
LeituraEcg obterLeitura() {
  LeituraEcg e;
  e.amostras = e.lacunas = e.timeoutsAdc = e.notificacoesPerdidas = UINT32_MAX;
  e.bpmValido = true; e.bpm = UINT8_MAX;
  return e;
}
uint32_t margemPilha() { return UINT32_MAX; }
}
namespace acelerometro {
LeituraAcelerometro obterLeitura() {
  LeituraAcelerometro a; a.amostras = a.lacunas = UINT32_MAX; return a;
}
uint32_t margemPilha() { return UINT32_MAX; }
}
namespace sensorGps {
LeituraGps obterLeitura() { return gpsTeste; }
uint32_t margemPilha() { return UINT32_MAX; }
}
namespace lorawan {
EstatisticasFilas obterEstatisticasFilas() {
  return {UINT32_MAX, UINT32_MAX, UINT32_MAX, UINT32_MAX};
}
bool ligadoARede() { return true; }
int16_t ultimoErro() { return INT16_MIN; }
uint32_t margemPilha() { return UINT32_MAX; }
}
namespace ecra {
uint32_t margemPilha() { return UINT32_MAX; }
uint32_t totalFalhasI2c() { return UINT32_MAX; }
}

struct FimTeste {};
std::vector<std::string> linhas;
void receber(const char* linha) {
  // Inclui folga de pelo menos 256 B no buffer reutilizado de 768 B.
  assert(std::strlen(linha) < 512);
  linhas.emplace_back(linha);
  if (linhas.size() % 4) return;
  if (linhas.size() == 16) throw FimTeste{};

  relogioTeste += configuracao::PERIODO_DIAGNOSTICO_MS;
  gpsTeste.snapshotValido = gpsTeste.posicaoValida = gpsTeste.satelitesValidos = true;
  gpsTeste.satelites = UINT8_MAX;
  gpsTeste.latitudeE6 = INT32_MIN; gpsTeste.longitudeE6 = INT32_MAX;
  gpsTeste.atualizadoMs = relogioTeste;
  gpsTeste.idadeFixMs = 1234;
  if (linhas.size() == 4) {
    gpsTeste.frasesComFix = UINT32_MAX; gpsTeste.hdop = FLT_MAX;
    // O maior valor de idade que nao e sentinela deve continuar positivo.
    gpsTeste.atualizadoMs = relogioTeste - (UINT32_MAX - 1);
    gpsTeste.idadeFixMs = UINT32_MAX - 1;
  } else if (linhas.size() == 8) {
    gpsTeste.frasesComFix = 2; gpsTeste.hdop = 1.5f;
  } else {
    gpsTeste.idadeFixMs = UINT32_MAX;
    gpsTeste.atualizadoMs = relogioTeste - UINT32_MAX;
  }
  diagnostico::publicar(UINT32_MAX, UINT32_MAX);
}
int main() {
  gpsTeste.caracteresNmea = gpsTeste.checksumsPassados = gpsTeste.errosChecksum = UINT32_MAX;
  diagnostico::iniciar();
  diagnostico::publicar(UINT32_MAX, UINT32_MAX);
  linhaSerieTeste = receber;
  try { tarefa(nullptr); } catch (const FimTeste&) {}
  assert(linhas.size() == 16);
  for (size_t i = 0; i < linhas.size(); i += 4) {
    assert(linhas[i].rfind("diag ", 0) == 0);
    assert(linhas[i + 1].rfind("mem ", 0) == 0);
    assert(linhas[i + 2].rfind("gps ", 0) == 0);
    const std::string prefixoMl = "ml mode=" + std::to_string(GUARDIAN_FALL_ML_MODE)
      + " ready=1 active=1 valid=1 calibrated=1 score=0.900000";
    assert(linhas[i + 3].rfind(prefixoMl, 0) == 0);
    assert(linhas[i + 3].find("stack_free_min_bytes=4294967295") != std::string::npos);
    // Preservar os campos NMEA existentes: nao alterar a semantica da linha diag.
    assert(linhas[i].find("nmea_chars=4294967295 nmea_ok=4294967295 nmea_bad=4294967295") != std::string::npos);
  }
  assert(linhas[0].find("gps_snapshot_age=-1 gps_age_ms=-1") != std::string::npos);
  assert(linhas[2] == "gps nmea_fix=0 sats=0 sats_valid=0 hdop=0.0 lat_e6=0 lon_e6=0");
  assert(linhas[4].find("gps_snapshot_age=4294967294 gps_age_ms=4294967294") != std::string::npos);
  assert(linhas[6].find("gps nmea_fix=4294967295 sats=255 sats_valid=1 hdop=") == 0);
  assert(linhas[6].find(" lat_e6=-2147483648 lon_e6=2147483647") != std::string::npos);
  assert(linhas[8].find("gps_snapshot_age=0 gps_age_ms=1234") != std::string::npos);
  assert(linhas[10] == "gps nmea_fix=3 sats=255 sats_valid=1 hdop=1.5 lat_e6=-2147483648 lon_e6=2147483647");
  assert(linhas[12].find("gps_snapshot_age=-1 gps_age_ms=-1") != std::string::npos);
  assert(linhas[14].find("gps nmea_fix=0 ") == 0);
  std::cout << "Diagnostico: linhas originais, modo ML configurado, sentinelas e buffer OK\n";
}
