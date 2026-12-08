#include <Arduino.h>
#include <math.h>
#include <esp_timer.h>
#include "../wearable/src/headers/config.h"

// A aquisicao e a conversao seguem accelerometer.cpp; nunca iniciar Wi-Fi.
constexpr int pins[3] = {configuracao::PINO_ACELEROMETRO_X, configuracao::PINO_ACELEROMETRO_Y, configuracao::PINO_ACELEROMETRO_Z};
constexpr int64_t periodo = 10000;
float zeroG[3], sensG[3];
bool medida = configuracao::CALIBRACAO_ADXL335_MEDIDA;
float posicoes[6][3] = {};
bool realizadas[6] = {};
int posicao = -1, nCal = 0;
double soma[3], soma2[3];
int64_t proxima = 0, inicio = 0, anterior = 0;
uint32_t amostras = 0, perdidas = 0, descartadas = 0, invalidas = 0;
int64_t jitterMax = 0;
bool captura = false;
char comando[32]; size_t comprimento = 0;

void ler(uint16_t mv[3], float g[3]) {
  for (int i = 0; i < 3; ++i) mv[i] = analogReadMilliVolts(pins[i]);
  for (int i = 0; i < 3; ++i) g[i] = (mv[i] - zeroG[i]) / sensG[i];
}
float norma(const float g[3]) { return sqrtf(g[0]*g[0] + g[1]*g[1] + g[2]*g[2]); }
void mostrar() {
  Serial.printf("# calibracao=%s zero_mV=%.3f,%.3f,%.3f sens_mV_g=%.3f,%.3f,%.3f\n", medida ? "medida" : "nominal", zeroG[0],zeroG[1],zeroG[2],sensG[0],sensG[1],sensG[2]);
  Serial.printf("constexpr float ZERO_ACELEROMETRO_EIXO_MV[3] = {%.3ff, %.3ff, %.3ff};\n",zeroG[0],zeroG[1],zeroG[2]);
  Serial.printf("constexpr float SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[3] = {%.3ff, %.3ff, %.3ff};\n",sensG[0],sensG[1],sensG[2]);
  Serial.printf("constexpr bool CALIBRACAO_ADXL335_MEDIDA = %s;\n", medida ? "true" : "false");
}
void terminarCal() {
  bool estavel = true;
  for (int i=0;i<3;i++) {
    float media = soma[i]/nCal;
    float desvio = sqrtf(fmaxf(0, soma2[i]/nCal - media*media));
    posicoes[posicao][i] = media;
    Serial.printf("# eixo=%c media=%.2f mV desvio=%.2f mV\n",'X'+i,media,desvio);
    if (desvio > 10 || media < configuracao::MINIMO_EIXO_ACELEROMETRO_MV || media > configuracao::MAXIMO_EIXO_ACELEROMETRO_MV) estavel = false;
  }
  realizadas[posicao] = estavel;
  if (!estavel) Serial.println("# AVISO: movimento/ruido excessivo ou tensao invalida; repetir posicao");
  posicao = -1;
  for (bool ok : realizadas) if (!ok) return;
  float novosZ[3], novosS[3];
  for (int i=0;i<3;i++) {
    novosZ[i]=(posicoes[2*i][i]+posicoes[2*i+1][i])/2;
    novosS[i]=(posicoes[2*i][i]-posicoes[2*i+1][i])/2;
    if (novosS[i] < 50 || novosS[i] > 1000) { Serial.println("# ERRO: sensibilidade invalida; verificar sentidos e repetir cal"); return; }
  }
  for(int i=0;i<3;i++) { zeroG[i]=novosZ[i]; sensG[i]=novosS[i]; }
  medida=true;
  for(int p=0;p<6;p++) {
    float g[3]; for(int i=0;i<3;i++) g[i]=(posicoes[p][i]-zeroG[i])/sensG[i];
    float m=norma(g); Serial.printf("# posicao %d norma=%.4f g%s\n",p+1,m,(m<0.9f || m>1.1f)?" AVISO: rever alinhamento":"");
  }
  mostrar();
}
void processar(const char* c) {
  if (!strcmp(c,"stop")) {
    if (!captura) { Serial.println("# captura inativa"); return; }
    captura=false; int64_t fim=esp_timer_get_time();
    double dur=(fim-inicio)/1000000.0;
    Serial.printf("# fim amostras=%lu duracao_s=%.6f taxa_hz=%.3f jitter_max_us=%lld slots_perdidos=%lu linhas_descartadas=%lu invalidas=%lu\n",(unsigned long)amostras,dur,dur>0?amostras/dur:0,(long long)jitterMax,(unsigned long)perdidas,(unsigned long)descartadas,(unsigned long)invalidas);
    return;
  }
  if (captura) return;
  if (!strcmp(c,"start")) {
    if (posicao>=0) { Serial.println("# aguarde fim da calibracao"); return; }
    amostras=perdidas=descartadas=invalidas=0; jitterMax=0; anterior=0;
    Serial.printf("# inicio calibracao=%s zero_mV=%.3f,%.3f,%.3f sens_mV_g=%.3f,%.3f,%.3f\n",medida?"medida":"nominal",zeroG[0],zeroG[1],zeroG[2],sensG[0],sensG[1],sensG[2]);
    Serial.println("ax,ay,az"); Serial.flush(); inicio=esp_timer_get_time(); proxima=inicio+periodo; captura=true; return;
  }
  if (!strcmp(c,"raw") || !strcmp(c,"status")) {
    uint16_t mv[3]; float g[3]; ler(mv,g);
    Serial.printf("# %s mV=%u,%u,%u g=%.4f,%.4f,%.4f norma=%.4f calibracao=%s\n",c,mv[0],mv[1],mv[2],g[0],g[1],g[2],norma(g),medida?"medida":"nominal"); return;
  }
  if (!strcmp(c,"show")) { mostrar(); return; }
  if (!strcmp(c,"cal")) { for(bool &v: realizadas) v=false; posicao=-1; Serial.println("# cal: colocar cada eixo em +1g e -1g; enviar x+ x- y+ y- z+ z-"); return; }
  const char* nomes[]={"x+","x-","y+","y-","z+","z-"};
  for(int i=0;i<6;i++) if (!strcmp(c,nomes[i])) {
    if(posicao>=0) { Serial.println("# aguarde fim da janela"); return; }
    posicao=i; nCal=0; for(int j=0;j<3;j++) soma[j]=soma2[j]=0;
    proxima=esp_timer_get_time()+periodo; Serial.printf("# %s: manter imovel durante 2 s\n",c); return;
  }
  Serial.println("# comandos: cal x+ x- y+ y- z+ z- show raw status start stop");
}
void setup() {
  Serial.begin(115200); analogReadResolution(12);
  for(int i=0;i<3;i++) { analogSetPinAttenuation(pins[i],ADC_11db); zeroG[i]=configuracao::ZERO_ACELEROMETRO_EIXO_MV[i]; sensG[i]=configuracao::SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[i]; }
  Serial.println("# ADXL335 pronto; comandos: cal show raw status start stop");
}
void loop() {
  while(Serial.available()) {
    char ch=Serial.read();
    if(ch=='\n' || ch=='\r') { if(comprimento) { comando[comprimento]=0; processar(comando); comprimento=0; } }
    else if(comprimento<sizeof(comando)-1) comando[comprimento++]=ch;
  }
  int64_t agora=esp_timer_get_time();
  if ((captura || posicao>=0) && agora>=proxima) {
    uint32_t saltos=(agora-proxima)/periodo;
    if(captura) perdidas+=saltos;
    else if(saltos) { Serial.println("# AVISO: janela interrompida por atraso; repetir posicao"); realizadas[posicao]=false; posicao=-1; delay(1); return; }
    proxima+=(int64_t)(saltos+1)*periodo;
    uint16_t mv[3]; float g[3]; int64_t instante=esp_timer_get_time(); ler(mv,g);
    if(posicao>=0) {
      for(int i=0;i<3;i++) { soma[i]+=mv[i]; soma2[i]+=(double)mv[i]*mv[i]; }
      if(++nCal==200) terminarCal();
    } else {
      if(anterior) { int64_t j=llabs((instante-anterior)-periodo); if(j>jitterMax) jitterMax=j; }
      anterior=instante;
      bool valido=true; for(int i=0;i<3;i++) if(mv[i]<configuracao::MINIMO_EIXO_ACELEROMETRO_MV || mv[i]>configuracao::MAXIMO_EIXO_ACELEROMETRO_MV) valido=false;
      if(!valido) invalidas++;
      char linha[96]; int len=snprintf(linha,sizeof(linha),"%.5f,%.5f,%.5f\n",g[0],g[1],g[2]);
      if(len>0 && len<(int)sizeof(linha) && Serial.availableForWrite()>=len) { Serial.write((const uint8_t*)linha,len); amostras++; } else descartadas++;
    }
  }
  delay(1);
}
