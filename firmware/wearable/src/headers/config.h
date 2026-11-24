#pragma once

#include <Arduino.h>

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

// Pilhas e prioridades das tarefas FreeRTOS.
constexpr uint32_t PILHA_ECG_BYTES = 6144;
constexpr uint32_t PILHA_ACELEROMETRO_BYTES = 4096;
constexpr uint32_t PILHA_GPS_BYTES = 4096;
constexpr uint32_t PILHA_REDE_BYTES = 8192;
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
constexpr uint32_t PERIODO_SINAL_MS = 30UL * 60UL * 1000UL;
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
constexpr float LIMIAR_QUEDA_LIVRE_G = 0.5f;
constexpr uint32_t DURACAO_QUEDA_LIVRE_MS = 80;
constexpr uint32_t JANELA_IMPACTO_MS = 500;
constexpr float LIMIAR_IMPACTO_G = 2.3f;
constexpr uint32_t DURACAO_IMOBILIDADE_MS = 3000;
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
