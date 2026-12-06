#include "../headers/display.h"

#include "../headers/config.h"
#include "../headers/display_icons.h"

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Wire.h>
#include <math.h>
#include <string.h>
#include <atomic>
#include <freertos/queue.h>
#include <freertos/task.h>

namespace {

Adafruit_SSD1306 oled(128, 64, &Wire, -1);
bool disponivel = false;
TaskHandle_t referenciaTarefa = nullptr;
StaticQueue_t controleSnapshots;
uint8_t memoriaSnapshots[sizeof(ecra::Snapshot)];
QueueHandle_t filaSnapshots = nullptr;
std::atomic<uint32_t> falhasI2c{0};
uint32_t ultimaTentativaI2c = 0;

bool enviarBuffer() {
  Wire.setClock(400000);
  // Adafruit::display() nao devolve erros; enviar o mesmo framebuffer com ACK verificado.
  const uint8_t comandos[] = {0, 0x21, 0, 127, 0x22, 0, 7};
  Wire.beginTransmission(0x3C);
  Wire.write(comandos, sizeof(comandos));
  bool ok = Wire.endTransmission() == 0;
  for (size_t i = 0; ok && i < 1024; i += 32) {
    Wire.beginTransmission(0x3C);
    Wire.write(uint8_t(0x40));
    Wire.write(oled.getBuffer() + i, 32);
    ok = Wire.endTransmission() == 0;
  }
  if (!ok) {
    ++falhasI2c; disponivel = false; ultimaTentativaI2c = millis();
  }
  return ok;
}

bool iniciarHardware() {
  ultimaTentativaI2c = millis();
  Wire.begin(configuracao::PINO_OLED_SDA, configuracao::PINO_OLED_SCL);
  Wire.setTimeOut(configuracao::TIMEOUT_I2C_MS);
  disponivel = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  oled.cp437(true);
  Wire.setClock(400000);
  Wire.beginTransmission(0x3C);
  disponivel = (Wire.endTransmission() == 0) && disponivel;
  if (!disponivel) ++falhasI2c;
  return disponivel;
}

void tarefa(void*) {
  iniciarHardware();
  ecra::Snapshot atual;
  eventos::EstadoEcran anterior;
  eventos::EstadoEcranInicializacao inicialAnterior;
  bool primeiro = true;
  TickType_t proximo = xTaskGetTickCount();
  for (;;) {
    xQueueReceive(filaSnapshots, &atual, portMAX_DELAY);
    vTaskDelayUntil(&proximo, pdMS_TO_TICKS(configuracao::PERIODO_RENDER_MS));
    xQueueReceive(filaSnapshots, &atual, 0); // Usar o estado mais recente apos a limitacao.
    if (!disponivel) {
      if (millis() - ultimaTentativaI2c < configuracao::REPETIR_OLED_MS) continue;
      if (!iniciarHardware()) continue;
      primeiro = true;
    }
    const bool mudou = primeiro || atual.ecran.tipo != anterior.tipo;
    using eventos::Ecran;
    switch (atual.ecran.tipo) {
      case Ecran::Inicializacao: {
        const auto& i = atual.inicializacao;
        if (mudou || i.etapa != inicialAnterior.etapa || i.sensor != inicialAnterior.sensor ||
            i.resultado != inicialAnterior.resultado || i.brilhoLogo != inicialAnterior.brilhoLogo ||
            i.quadroAnimacao != inicialAnterior.quadroAnimacao) {
          if (i.etapa == eventos::EtapaEcranInicializacao::Logo) ecra::mostrarLogo(i.brilhoLogo);
          else if (i.sensor) ecra::mostrarResultadoInicializacao(i.sensor, i.resultado);
          else ecra::mostrarInicializacao(i.quadroAnimacao);
        }
        inicialAnterior = i;
        break;
      }
      case Ecran::Suspeita:
        if (mudou || atual.ecran.causa != anterior.causa ||
            atual.ecran.segundosRestantes != anterior.segundosRestantes)
          ecra::mostrarSuspeita(atual.ecran.causa, atual.ecran.segundosRestantes);
        break;
      case Ecran::EmergenciaAtiva:
      case Ecran::EmergenciaCancelada:
        if (mudou) ecra::mostrarEstadoEmergencia(atual.ecran.tipo == Ecran::EmergenciaAtiva);
        break;
      case Ecran::Falha:
        ecra::mostrarNormal({}, millis(), mudou);
        break;
      default:
        ecra::mostrarNormal(atual.indicadores, millis(), mudou);
        break;
    }
    anterior = atual.ecran; primeiro = false;
    // Nao recuperar periodos atrasados apos uma falha I2C prolongada.
    proximo = xTaskGetTickCount();
  }
}

void textoCentrado(const char* texto, uint8_t tamanho, int16_t y, int16_t centroX = 64) {
  oled.setTextSize(tamanho);
  int16_t limiteX = 0;
  int16_t limiteY = 0;
  uint16_t largura = 0;
  uint16_t altura = 0;
  oled.getTextBounds(texto, 0, y, &limiteX, &limiteY, &largura, &altura);
  oled.setCursor(centroX - largura / 2 - limiteX, y);
  oled.print(texto);
}

void desenharEngrenagem(uint8_t quadro) {
  constexpr uint8_t PONTOS = 48;
  constexpr float RAIO_INTERIOR = 11.0f;
  constexpr float RAIO_EXTERIOR = 16.0f;
  constexpr float PI_F = 3.14159265f;
  float fase = quadro * PI_F / 24.0f;
  int16_t xAnterior = 0;
  int16_t yAnterior = 0;

  for (uint8_t indice = 0; indice <= PONTOS; ++indice) {
    uint8_t ponto = indice % PONTOS;
    uint8_t faseDente = ponto % 4;
    float raio = (faseDente == 1 || faseDente == 2) ? RAIO_EXTERIOR : RAIO_INTERIOR;
    float angulo = fase + ponto * (2.0f * PI_F / PONTOS);
    int16_t x = 64 + (int16_t)lroundf(cosf(angulo) * raio);
    int16_t y = 21 + (int16_t)lroundf(sinf(angulo) * raio);
    if (indice > 0) {
      oled.drawLine(xAnterior, yAnterior, x, y, SSD1306_WHITE);
    }
    xAnterior = x;
    yAnterior = y;
  }

  oled.fillCircle(64, 21, 4, SSD1306_WHITE);
  oled.fillCircle(64, 21, 2, SSD1306_BLACK);
}

void definirContraste(uint8_t brilho) {
  oled.ssd1306_command(SSD1306_SETCONTRAST);
  oled.ssd1306_command(brilho);
}

void desenharIndicador(int16_t x, int16_t y, const uint8_t* bitmap,
                       uint8_t largura, uint8_t altura, bool ok) {
  oled.drawBitmap(x - largura / 2, y - altura / 2, bitmap, largura, altura,
                  SSD1306_WHITE);
  if (!ok) {
    const int16_t cruzX = x + largura / 2 + 1;
    const int16_t cruzY = y - altura / 2 + 4;
    oled.fillCircle(cruzX, cruzY, 6, SSD1306_BLACK);
    oled.drawLine(cruzX - 3, cruzY - 3, cruzX + 3, cruzY + 3, SSD1306_WHITE);
    oled.drawLine(cruzX - 3, cruzY + 3, cruzX + 3, cruzY - 3, SSD1306_WHITE);
  }
}

void desenharLogoLoRaGuardian() {
  // Símbolo de rádio simplificado para manter a marca legível em 128x64.
  oled.drawCircle(18, 23, 3, SSD1306_WHITE);
  oled.drawCircle(18, 23, 8, SSD1306_WHITE);
  oled.drawCircle(18, 23, 13, SSD1306_WHITE);
  oled.fillCircle(18, 23, 2, SSD1306_WHITE);

  oled.setTextSize(1);
  oled.setCursor(37, 19);
  oled.print("LoRa Guardian");
  textoCentrado("Seguranca para alem", 1, 43);
  textoCentrado("da cobertura movel.", 1, 53);
}

}  // namespace

namespace ecra {

/**
 * @brief Inicializa o barramento I2C e o OLED SSD1306 integrado.
 * @param nenhum.
 * @return nenhum; a disponibilidade é guardada internamente.
 * @details Inicia Wire nos pinos SDA/SCL configurados, tenta iniciar o ecrã no
 * endereço 0x3C e regista a falha na consola. As rotinas de desenho verificam
 * se o controlador está disponível antes de atualizar o ecrã.
 * @note Chamada por setup() antes da primeira apresentação do estado.
 */
void iniciar() {
  filaSnapshots = xQueueCreateStatic(1, sizeof(Snapshot), memoriaSnapshots, &controleSnapshots);
  if (xTaskCreatePinnedToCore(tarefa, "OLED", configuracao::PILHA_OLED_BYTES, nullptr,
                             configuracao::PRIORIDADE_OLED, &referenciaTarefa, 1) != pdPASS) {
    referenciaTarefa = nullptr;
    filaSnapshots = nullptr;
    Serial.println("OLED task unavailable; safety monitoring continues");
  }
}

void publicar(const Snapshot& snapshot) {
  if (filaSnapshots) xQueueOverwrite(filaSnapshots, &snapshot);
}
uint32_t margemPilha() { return referenciaTarefa ? uxTaskGetStackHighWaterMark(referenciaTarefa) : 0; }
uint32_t totalFalhasI2c() { return falhasI2c.load(); }

void mostrarNormal(const IndicadoresNormais& indicadores, uint32_t agora, bool entrou) {
  if (!disponivel) {
    return;
  }

  // Contar BPM × milissegundos permite manter a fase quando o valor de BPM muda.
  constexpr uint32_t FASE_POR_BATIMENTO = 60000;
  static uint32_t instanteAnterior = 0;
  static uint32_t faseBatimento = 0;
  static IndicadoresNormais anteriores;
  static bool pulsoAnterior = false;
  const uint32_t decorrido = agora - instanteAnterior;
  instanteAnterior = agora;

  if (entrou || !indicadores.bpm || !anteriores.bpm) {
    faseBatimento = 0;
  } else {
    faseBatimento = (faseBatimento + (decorrido % FASE_POR_BATIMENTO) * anteriores.bpm) %
                    FASE_POR_BATIMENTO;
  }
  const bool pulso = indicadores.bpm &&
                     faseBatimento < indicadores.bpm * configuracao::DURACAO_PULSO_CORACAO_MS;
  if (!entrou && pulso == pulsoAnterior && indicadores.bpm == anteriores.bpm &&
      indicadores.acelerometroOk == anteriores.acelerometroOk &&
      indicadores.gpsOk == anteriores.gpsOk && indicadores.loraOk == anteriores.loraOk) {
    return;
  }
  anteriores = indicadores;
  pulsoAnterior = pulso;

  using namespace iconesEcra;
  oled.clearDisplay();
  if (entrou) {
    definirContraste(0xCF);
  }
  oled.setTextColor(SSD1306_WHITE);
  if (pulso) {
    desenharIndicador(32, 16, CORACAO_PULSO, LARGURA_CORACAO_PULSO,
                      ALTURA_CORACAO_PULSO, true);
  } else {
    desenharIndicador(32, 16, CORACAO, LARGURA_CORACAO, ALTURA_CORACAO, indicadores.bpm != 0);
  }
  if (indicadores.bpm) {
    char valor[4];
    snprintf(valor, sizeof(valor), "%u", (unsigned)indicadores.bpm);
    textoCentrado(valor, 1, 12, 32);
  }
  desenharIndicador(96, 16, QUEDA, LARGURA_QUEDA, ALTURA_QUEDA, indicadores.acelerometroOk);
  desenharIndicador(32, 48, GPS, LARGURA_GPS, ALTURA_GPS, indicadores.gpsOk);
  desenharIndicador(96, 48, LORA, LARGURA_LORA, ALTURA_LORA, indicadores.loraOk);
  enviarBuffer();
}

void mostrarSuspeita(Causa causa, uint32_t segundosRestantes) {
  if (!disponivel) {
    return;
  }

  using namespace iconesEcra;
  oled.clearDisplay();
  definirContraste(0xCF);
  oled.setTextColor(SSD1306_WHITE);

  if (causa == Causa::Queda || causa == Causa::Ambas) {
    const int16_t centro = causa == Causa::Ambas ? 42 : 64;
    desenharIndicador(centro, 15, QUEDA, LARGURA_QUEDA, ALTURA_QUEDA, true);
  }
  if (causa == Causa::Cardiaca || causa == Causa::Ambas) {
    const int16_t centro = causa == Causa::Ambas ? 86 : 64;
    desenharIndicador(centro, 15, CORACAO, LARGURA_CORACAO, ALTURA_CORACAO, true);
    oled.fillRect(centro - 1, 10, 3, 8, SSD1306_WHITE);
    oled.fillRect(centro - 1, 20, 3, 3, SSD1306_WHITE);
  }

  // A fonte integrada usa CP437: 0xA1 representa "í".
  const bool causasCombinadas = causa == Causa::Ambas;
  if (causasCombinadas) {
    textoCentrado("Queda e", 1, 28);
    textoCentrado("irregularidade", 1, 36);
    textoCentrado("card\xA1" "aca", 1, 44);
  } else if (causa == Causa::Cardiaca) {
    textoCentrado("Irregularidade", 1, 30);
    textoCentrado("card\xA1" "aca detetada", 1, 39);
  } else {
    textoCentrado("Queda detectada", 1, 34);
  }

  if (segundosRestantes) {
    char tempo[16];
    snprintf(tempo, sizeof(tempo), "%lu s", (unsigned long)segundosRestantes);
    textoCentrado(tempo, causasCombinadas ? 1 : 2, causasCombinadas ? 54 : 48);
  } else {
    textoCentrado("A cancelar...", 1, 54);
  }
  enviarBuffer();
}

void mostrarEstadoEmergencia(bool ativa) {
  if (!disponivel) {
    return;
  }

  oled.clearDisplay();
  definirContraste(0xCF);
  oled.setTextColor(SSD1306_WHITE);
  textoCentrado("Protocolo de", 1, 10);
  textoCentrado("Emerg\x88ncia", 2, 22);
  textoCentrado(ativa ? "Ativo" : "Cancelado", 2, 44);
  enviarBuffer();
}

/**
 * @brief Desenha o logotipo monocromático com o contraste de uma etapa da animação.
 * @param brilho Contraste do OLED entre 0 (apagado) e 255 (máximo).
 * @return nenhum.
 * @details Mostra o símbolo de rádio, "LoRa Guardian" e o lema em duas linhas.
 * @note Chamado apenas durante a tela de abertura.
 */
void mostrarLogo(uint8_t brilho) {
  if (!disponivel) {
    return;
  }

  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  desenharLogoLoRaGuardian();
  definirContraste(brilho);
  enviarBuffer();
}

/**
 * @brief Desenha a animação da roda dentada e o texto de inicialização.
 * @param quadro Fase de rotação da engrenagem, de 0 a 7.
 * @return nenhum.
 * @details A engrenagem roda acima do texto centrado no OLED SSD1306.
 * @note Chamado durante as verificações iniciais quando não há resultado na fila.
 */
void mostrarInicializacao(uint8_t quadro) {
  if (!disponivel) {
    return;
  }

  oled.clearDisplay();
  definirContraste(0xCF);
  oled.setTextColor(SSD1306_WHITE);
  desenharEngrenagem(quadro % 8);
  textoCentrado("A inicializar", 1, 48);
  enviarBuffer();
}

/**
 * @brief Apresenta o resultado de uma verificação inicial.
 * @param sensor Nome curto do sensor ou serviço verificado.
 * @param resultado Texto do resultado, por exemplo "OK" ou "PENDENTE".
 * @return nenhum.
 * @details Centra o nome e o resultado em duas linhas; a duração é gerida pelo chamador.
 * @note Chamado pela fila de resultados do arranque.
 */
void mostrarResultadoInicializacao(const char* sensor, const char* resultado) {
  if (!disponivel) {
    return;
  }

  oled.clearDisplay();
  definirContraste(0xCF);
  oled.setTextColor(SSD1306_WHITE);
  uint8_t tamanhoSensor = strlen(sensor) > 10 ? 1 : 2;
  textoCentrado(sensor, tamanhoSensor, 12);
  textoCentrado(resultado, 2, 38);
  enviarBuffer();
}

}  // namespace ecra
