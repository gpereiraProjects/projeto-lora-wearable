#include "../src/cpp/diagnostics.cpp"
#include <cassert>
#include <cstring>
#include <stdexcept>
namespace fall_ml {
bool consumirTrace(TraceJanela& t) {
  static bool primeiro = true;
  if (!primeiro) return false;
  primeiro = false; t.eventos = 2; t.valido = true;
  t.resultado.sequencia = 123; t.resultado.indicePico = 199; t.resultado.positivo = true;
  t.resultado.consecutivas = 2;
  t.resultado.probabilidade = 0.9f; t.resultado.picoG = 2.5f;
  t.resultado.cossenoEstatico = 0.25f; t.resultado.normaInicial = 0.5f; t.resultado.normaFinal = 1.0f;
  t.resultado.quedaLivre = 4; t.resultado.larguraImpacto = 12;
  t.resultado.energiaImpacto = 0.2f; t.resultado.desvioAposPico = 0.0f;
  return true;
}
Diagnostico obterDiagnostico() { return {}; }
uint32_t margemPilha() { return 0; }
}
namespace ecg { LeituraEcg obterLeitura() { return {}; } uint32_t margemPilha() { return 0; } }
namespace acelerometro { LeituraAcelerometro obterLeitura() { LeituraAcelerometro a; a.eixosG[0]=1; a.amostras=1; return a; } uint32_t margemPilha() { return 0; } }
namespace sensorGps { LeituraGps obterLeitura() { return {}; } uint32_t margemPilha() { return 0; } }
namespace lorawan { EstatisticasFilas obterEstatisticasFilas() { return {}; } bool ligadoARede() { return false; } int16_t ultimoErro() { return 0; } uint32_t margemPilha() { return 0; } }
namespace ecra { uint32_t margemPilha() { return 0; } uint32_t totalFalhasI2c() { return 0; } }
static bool evento = false;
void receberTrace(const char* linha) {
  if (!std::strncmp(linha, "ML_TRACE ", 9)) {
    assert(std::strstr(linha, "seq=123 valid=1 score=0.900000 peak_g=2.5000 peak_idx=199 consec=2 pos=1"));
    assert(std::strstr(linha, "cos_st=0.2500 pre_n=0.5000 post_n=1.0000 ff=4 imp_w=12 imp_e=0.2000 post_std=0.0000 events=2"));
    evento = true;
  }
  if (!std::strncmp(linha, "ACC_TRACE ", 10)) {
    assert(evento && std::strstr(linha, "ax=1.0000 ay=0.0000 az=0.0000"));
    throw std::runtime_error("fim");
  }
}
int main() {
  diagnostico::iniciar(); diagnostico::publicar(0,0); linhaSerieTeste = receberTrace;
  try { tarefa(nullptr); } catch (const std::runtime_error&) { return 0; }
  return 1;
}
