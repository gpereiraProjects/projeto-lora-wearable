#include "../src/headers/network_policy.h"
#include "../src/headers/gps.h"
#include <iostream>
int main() {
  assert(configuracao::HEARTBEAT_DEMONSTRACAO_MS == 60000);
  assert(configuracao::HEARTBEAT_PRODUCAO_MS == 300000);
  assert(configuracao::PERIODO_SINAL_MS == (GUARDIAN_DEMONSTRACAO ? 60000 : 300000));
  const uint32_t bases[] = {120000, 240000, 480000, 960000, 1920000, 3600000};
  for (uint8_t i = 0; i < 6; ++i) {
    const uint32_t b = politicaRede::backoffJoin(i, 12345);
    assert(b >= bases[i] * 9 / 10 && b <= std::min(uint32_t(3600000), bases[i] * 11 / 10));
  }
  assert(politicaRede::backoffJoin(1, 0) != politicaRede::backoffJoin(1, 1234));
  assert(politicaRede::backoffEnvio(0) == 60000 && politicaRede::backoffEnvio(5) == 1800000);
  politicaRede::Orcamento o;
  const uint32_t intervalo = politicaRede::intervaloAirtime(2000);
  assert(intervalo >= 200000); // SF alto: HB de 1 min nunca autoriza ultrapassar 1%.
  o.reservar(INT64_C(5000000), intervalo);
  assert(o.restante(INT64_C(5000000)) == intervalo);
  assert(o.restante(INT64_C(5000000) + (int64_t)intervalo * 1000) == 0);
  if (!GUARDIAN_DEMONSTRACAO) assert(intervalo >= 5760000); // 30 s/dia, nao apenas 5 min.
  std::cout << "Perfil " << GUARDIAN_DEMONSTRACAO << ": heartbeat, airtime e backoff/jitter OK\n";
}
