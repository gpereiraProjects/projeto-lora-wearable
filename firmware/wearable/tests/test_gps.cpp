#include "../src/cpp/gps.cpp"
#include <iostream>
#include <string>
struct FimTeste {};
void adicionar(const char* texto) {
  uint8_t checksum = 0;
  for (const char* c = texto; *c; ++c) checksum ^= *c;
  char fim[8]; snprintf(fim, sizeof(fim), "*%02X\r\n", checksum);
  const std::string frase = std::string("$") + texto + fim;
  for (uint8_t c : frase) bytesUartTeste.push_back(c);
}
int main() {
  falharBufferUartTeste = true;
  assert(!sensorGps::iniciar() && mutexGps == nullptr);
  falharBufferUartTeste = false;
  assert(sensorGps::iniciar());
  relogioTeste = 1000;
  adicionar("GPRMC,123519.00,A,3843.2000,N,00908.4000,W,0.0,0.0,061226,,,A");
  adicionar("GPGGA,123519.00,3843.2000,N,00908.4000,W,1,08,0.9,545.4,M,46.9,M,,");
  bloqueioUartTeste = [] { throw FimTeste{}; };
  try { tarefa(nullptr); } catch (const FimTeste&) {}
  const auto atual = sensorGps::obterLeitura();
  assert(atual.snapshotValido && atual.posicaoValida && atual.horaValida);
  assert(atual.latitudeE6 == 38720000 && atual.longitudeE6 == -9140000);
  assert(atual.satelites == 8 && atual.checksumsPassados == 2);
  relogioTeste = 3001;
  const auto antigo = sensorGps::obterLeitura();
  assert(!antigo.posicaoValida && !antigo.horaValida && estado.atualizadoMs == 1000);
  assert(sensorGps::margemPilha() == 1024);
  std::cout << "GPS/TinyGPS++ real: buffer, NMEA, UART bloqueante e frescura do snapshot OK\n";
}
