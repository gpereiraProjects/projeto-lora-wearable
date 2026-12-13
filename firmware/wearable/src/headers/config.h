#pragma once

#include <Arduino.h>

// 1 = ensaio/demonstracao; definir -DGUARDIAN_DEMONSTRACAO=0 para producao.
#ifndef GUARDIAN_DEMONSTRACAO
#define GUARDIAN_DEMONSTRACAO 1
#endif
static_assert(GUARDIAN_DEMONSTRACAO == 0 || GUARDIAN_DEMONSTRACAO == 1, "Perfil invalido");

// 0 = heuristica apenas; 1 = ML em sombra; 2 = ML ativo com fallback.
// Modo sombra por omissao; definir 2 para ensaiar o modo ativo experimental.
#ifndef GUARDIAN_FALL_ML_MODE
#define GUARDIAN_FALL_ML_MODE 2
#endif
static_assert(GUARDIAN_FALL_ML_MODE >= 0 && GUARDIAN_FALL_ML_MODE <= 2, "Modo ML invalido");

// Trace ligado para o ensaio de bancada; definir 0 para o desativar.
#ifndef GUARDIAN_FALL_ML_TRACE
#define GUARDIAN_FALL_ML_TRACE 0
#endif
static_assert(GUARDIAN_FALL_ML_TRACE == 0 || GUARDIAN_FALL_ML_TRACE == 1, "Trace ML invalido");

namespace configuracao {

// GPIO da placa, rádio, OLED e periféricos externos.
constexpr int PINO_LORA_SCK = 5;
constexpr int PINO_LORA_MISO = 19;
constexpr int PINO_LORA_MOSI = 27;
constexpr int PINO_LORA_CS = 18;
constexpr int PINO_LORA_DIO0 = 26;
constexpr int PINO_LORA_RESET = 14;
constexpr int PINO_LORA_DIO1 = 33;
constexpr int PINO_OLED_SDA = 21;
constexpr int PINO_OLED_SCL = 22;
constexpr int PINO_GPS_RX = 17;
constexpr int PINO_GPS_TX = 16;
constexpr int PINO_ACELEROMETRO_X = 4;
constexpr int PINO_ACELEROMETRO_Y = 34;
constexpr int PINO_ACELEROMETRO_Z = 39;
constexpr int PINO_ECG = 36;
constexpr int PINO_BOTAO = 13;
constexpr int PINO_AVISADOR = 23;
static_assert(PINO_ACELEROMETRO_X != PINO_ECG && PINO_ACELEROMETRO_Y != PINO_ECG &&
              PINO_ACELEROMETRO_Z != PINO_ECG, "ADXL335 nao pode partilhar o pino do ECG");
static_assert(PINO_ACELEROMETRO_X != PINO_ACELEROMETRO_Y && PINO_ACELEROMETRO_X != PINO_ACELEROMETRO_Z &&
              PINO_ACELEROMETRO_Y != PINO_ACELEROMETRO_Z, "Eixos ADXL335 requerem pinos distintos");

// Pilhas e prioridades das tarefas FreeRTOS.
constexpr uint32_t PILHA_ECG_BYTES = 6144;
constexpr uint32_t PILHA_ACELEROMETRO_BYTES = 4096;
constexpr uint32_t PILHA_GPS_BYTES = 4096;
constexpr uint32_t PILHA_REDE_BYTES = 8192;
constexpr uint32_t PILHA_OLED_BYTES = 6144;
constexpr uint32_t PILHA_DIAGNOSTICO_BYTES = 4096;
constexpr uint32_t PILHA_FALL_ML_BYTES = 4096;
constexpr uint8_t PRIORIDADE_FALL_ML = 1;
constexpr uint8_t CORE_FALL_ML = 0;
constexpr uint32_t IDADE_MAXIMA_AMOSTRA_ML_US = 30000;
constexpr uint32_t IDADE_MAXIMA_RESULTADO_ML_US = 500000;
constexpr uint32_t COOLDOWN_FALL_ML_US = 5000000;
constexpr uint8_t PRIORIDADE_SEGURANCA = 3;
constexpr uint8_t PRIORIDADE_OLED = 1;
constexpr uint8_t PRIORIDADE_DIAGNOSTICO = 1;
constexpr uint32_t PERIODO_RENDER_MS = 50;
constexpr uint16_t TIMEOUT_I2C_MS = 20;
constexpr uint32_t REPETIR_OLED_MS = 5000;
constexpr uint32_t FRESCURA_SNAPSHOT_GPS_MS = 2000;
constexpr uint32_t POLLING_CLASSE_C_MS = 20;
constexpr uint8_t PRIORIDADE_ECG = 5;
constexpr uint8_t PRIORIDADE_ACELEROMETRO = 4;
constexpr uint8_t PRIORIDADE_GPS = 2;
constexpr uint8_t PRIORIDADE_REDE = 2;

// Cadências de execução e validade das medições.
constexpr uint32_t PERIODO_CICLO_MS = 10;
constexpr uint32_t PERIODO_ECRA_MS = 1000;
constexpr uint32_t DURACAO_PULSO_CORACAO_MS = 120;
constexpr uint32_t DURACAO_LOGO_INICIAL_MS = 1800;
constexpr uint32_t DURACAO_TEXTO_INICIALIZAR_MS = 2000;
constexpr uint32_t PERIODO_ANIMACAO_LOGO_MS = 100;
constexpr uint32_t PERIODO_ANIMACAO_INICIAL_MS = 150;
constexpr uint32_t DURACAO_RESULTADO_INICIAL_MS = 2000;
constexpr uint32_t LIMITE_TESTES_INICIALIZACAO_MS = 30000;
constexpr uint32_t PERIODO_DIAGNOSTICO_MS = 5000;
constexpr uint32_t WATCHDOG_REDE_MS = 30000;
constexpr uint32_t PERIODO_ECG_US = 5000;  // 200 Hz, a confirmar na placa
constexpr uint32_t PERIODO_ACELEROMETRO_MS = 10;   // 100 Hz, a confirmar na placa
constexpr uint16_t MINIMO_EIXO_ACELEROMETRO_MV = 100;
constexpr uint16_t MAXIMO_EIXO_ACELEROMETRO_MV = 3200;
constexpr uint32_t LACUNA_ECG_US = 20000;
constexpr uint32_t INICIALIZACAO_ECG_MS = 10000;
constexpr uint32_t IDADE_MAXIMA_GPS_MS = 10000;
constexpr uint8_t AMOSTRAS_MINIMAS_TESTE_ACELEROMETRO = 50;
constexpr float MAGNITUDE_MINIMA_TESTE_ACELEROMETRO_G = 0.5f;
constexpr float MAGNITUDE_MAXIMA_TESTE_ACELEROMETRO_G = 1.5f;
constexpr float VARIACAO_MAXIMA_TESTE_ACELEROMETRO_G = 0.3f;

// Tempos dos eventos e da interface.
constexpr uint32_t HEARTBEAT_PRODUCAO_MS = 300000;
constexpr uint32_t HEARTBEAT_DEMONSTRACAO_MS = 60000;
constexpr bool DEMONSTRACAO = GUARDIAN_DEMONSTRACAO;
constexpr uint32_t PERIODO_SINAL_MS = DEMONSTRACAO ? HEARTBEAT_DEMONSTRACAO_MS : HEARTBEAT_PRODUCAO_MS;
// 1 min e apenas para ensaio: NAO dispensa limites legais nem a FUP da TTN publica.
// Mesmo 5 min pode ser adiado em SF alto: 1% EU868 (36000 ms/h), e em producao
// orcamento adicional de 1250 ms/h = 30 s/dia. ACKs/downlinks: TTN limita a 10/dia.
constexpr uint32_t AIRTIME_EU868_MS_HORA = 36000;
constexpr uint32_t AIRTIME_PERFIL_MS_HORA = DEMONSTRACAO ? 36000 : 1250;
constexpr uint32_t JANELA_CANCELAMENTO_MS = 7000;
constexpr uint32_t PRESSAO_CANCELAMENTO_MS = 2000;
constexpr uint32_t DURACAO_ECRA_CANCELAMENTO_MS = 2000;
constexpr uint32_t JANELA_ENTRE_CLIQUES_SOS_MS = 700;
constexpr uint32_t ANTIRRESSALTO_BOTAO_MS = 35;
constexpr uint32_t LIMITE_AVISADOR_MS = 30000;
constexpr uint32_t PONTO_MORSE_MS = 150;
constexpr uint32_t AVISO_LIGADO_MS = 500;
constexpr uint32_t AVISO_DESLIGADO_MS = 1000;
constexpr uint32_t ALARME_LIGADO_MS = 1000;
constexpr uint32_t ALARME_DESLIGADO_MS = 5000;

// Configuração de rede e GPS.
constexpr uint32_t REPETIR_ADESAO_MS = 120000;
constexpr uint32_t REPETIR_ADESAO_MAX_MS = 60UL * 60UL * 1000UL;
constexpr uint32_t REPETIR_ENVIO_MS = 60000;
constexpr uint8_t PORTA_APLICACAO = 3;
constexpr uint8_t PORTA_COMANDOS = 4;
constexpr uint32_t VELOCIDADE_GPS_BAUD = 9600;
constexpr uint32_t TAMANHO_BUFFER_GPS = 2048;

// Valores experimentais: recalibrar e validar com movimentos controlados.
constexpr float ALIMENTACAO_ACELEROMETRO_MV = 3300.0f;
constexpr float ZERO_ACELEROMETRO_MV = ALIMENTACAO_ACELEROMETRO_MV / 2.0f;
constexpr float SENSIBILIDADE_ACELEROMETRO_MV_G = ALIMENTACAO_ACELEROMETRO_MV * 0.1f;
// Calibracao medida em seis orientacoes para o sensor e alimentacao do ensaio.
// AnalogReadMilliVolts calibra o ADC, nao o sensor. Ordem fisica X/Y/Z.
constexpr float ZERO_ACELEROMETRO_EIXO_MV[3] = {1644.127f, 1616.073f, 1736.710f};
constexpr float SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[3] = {320.862f, 323.142f, 318.080f};
constexpr bool CALIBRACAO_ADXL335_MEDIDA = true;
static_assert(SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[0] > 0 &&
              SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[1] > 0 &&
              SENSIBILIDADE_ACELEROMETRO_EIXO_MV_G[2] > 0, "Sensibilidade ADXL335 invalida");
constexpr float LIMIAR_QUEDA_LIVRE_G = 0.5f;
constexpr uint32_t DURACAO_QUEDA_LIVRE_MS = 80;
constexpr uint32_t JANELA_IMPACTO_MS = 500;
constexpr float LIMIAR_IMPACTO_G = 2.3f;
constexpr uint32_t DURACAO_IMOBILIDADE_MS = 3000;
constexpr uint32_t LIMITE_FASE_IMOBILIDADE_MS = 10000;
constexpr float VARIACAO_IMOBILIDADE_G = 0.18f;
constexpr float LIMIAR_MOVIMENTO_G = 0.08f;
constexpr uint32_t ESPERA_APOS_QUEDA_MS = 10000;

// Heurísticas de protótipo, sem valor diagnóstico.
constexpr uint8_t BPM_MINIMO_ECG = 40;
constexpr uint8_t BPM_MAXIMO_ECG = 180;
constexpr uint16_t AMOSTRAS_MINIMAS_ECG = 150;
constexpr uint16_t AMPLITUDE_MINIMA_ECG = 30;
constexpr uint16_t AMPLITUDE_MAXIMA_ECG = 2000;
constexpr uint16_t SATURACAO_INFERIOR_ECG = 20;
constexpr uint16_t SATURACAO_SUPERIOR_ECG = 4000;
constexpr uint32_t SINAL_ESTAVEL_ECG_MS = 2000;
constexpr uint32_t ESPERA_ALARME_ECG_MS = 60000;
constexpr uint8_t ALTERACAO_BPM_ECG = 35;
constexpr uint32_t DURACAO_ALTERACAO_ECG_MS = 15000;
constexpr uint32_t DURACAO_RR_IRREGULAR_MS = 15000;
constexpr float VARIACAO_RR_ECG = 0.25f;

}  // namespace configuracao
