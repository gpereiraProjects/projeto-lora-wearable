#include "../src/cpp/display.cpp"
#include <iostream>
int main() {
  ecra::iniciar();
  assert(Wire.transacoes == 0); // Criar a tarefa nao toca no I2C do contexto do botao.
  ecra::Snapshot s;
  s.ecran.tipo = eventos::Ecran::Normal;
  ecra::publicar(s);
  s.ecran.tipo = eventos::Ecran::EmergenciaAtiva;
  ecra::publicar(s);
  assert(Wire.transacoes == 0 && uxQueueMessagesWaiting(filaSnapshots) == 1);
  ecra::Snapshot recebido;
  assert(xQueueReceive(filaSnapshots, &recebido, 0) == pdTRUE);
  assert(recebido.ecran.tipo == eventos::Ecran::EmergenciaAtiva);
  disponivel = true; Wire.falhar = true;
  assert(!enviarBuffer() && !disponivel && Wire.transacoes == 1 && ecra::totalFalhasI2c() == 1);
  ecra::publicar(s);
  assert(Wire.transacoes == 1); // Falha do consumidor nao bloqueia o produtor.
  Wire.falhar = false; disponivel = true;
  assert(enviarBuffer() && Wire.transacoes == 34);
  assert(ecra::margemPilha() == 1024);
  std::cout << "OLED: mailbox substituivel, produtor sem I2C, abortar na primeira falha OK\n";
}
