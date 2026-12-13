# Teste do ECG do wearable

O sketch [`teste_ecg.ino`](teste_ecg.ino) usa o [módulo ECG do firmware](../../wearable/src/cpp/ecg.cpp) para ler a saída analógica do **DFRobot SEN0213** e apresentar a taxa de amostragem, a validade do sinal e a estimativa de batimentos por minuto (BPM). O sketch simula um acelerómetro em repouso para permitir que o algoritmo aprenda uma referência com o wearable parado.

## Montagem

Com a LILYGO desligada do USB e da bateria, liga o SEN0213 conforme a [pinagem do wearable](../../../hardware/wiring.md). O SEN0213 aceita alimentação a 3,3 V e tem saída analógica até 3,3 V. [Ficha do SEN0213](https://wiki.dfrobot.com/sen0213/)

| Pino do SEN0213 | Pino da LILYGO |
| --- | --- |
| `VCC` ou `+` | `3V3` |
| `GND` ou `−` | `GND` |
| `OUT` ou `SIGNAL` | `GPIO36` (`ADC1`) |

Para ensaiar com um ritmo conhecido, usa um simulador de ECG compatível com o cabo do SEN0213. Mantém os elétrodos afastados de qualquer pessoa enquanto a placa estiver ligada por USB ou a equipamento de bancada. [Guia de avaliação do AD8232](https://www.analog.com/media/en/technical-documentation/user-guides/ad8232-evalz_ug-514.pdf)

## Procedimento

1. Abre [`teste_ecg.ino`](teste_ecg.ino) no Arduino IDE, a partir da pasta original do projeto. Seleciona a placa e a porta da LILYGO.
2. Mantém **Erase All Flash Before Sketch Upload → Disabled** para preservar a NVS. Faz **Upload** e abre o **Monitor Série a 115200 baud**.
3. Confirma as mensagens `ECG no GPIO 36. Acelerometro simulado em repouso.` e `Taxa alvo: 200 Hz. A aguardar sinal valido.`
4. Observa várias linhas consecutivas. Confirma que `amostras` aumenta de forma regular, que a taxa está perto de **200 Hz** e que `lacunas` permanece a zero. Observa também `sinal`, `BPM` e `referencia` para verificar quando o algoritmo apresenta uma estimativa.

## Campos do Monitor Série

| Campo | Significado |
| --- | --- |
| Hora no início da linha | Hora registada pelo Monitor Série. |
| `sinal=valido` | O sinal cumpre os critérios do firmware para número de amostras, amplitude e saturação do ADC, durante o tempo de estabilidade exigido. |
| `BPM` | Estimativa do ritmo baseada nos intervalos entre picos detetados, com uma média de até cinco estimativas recentes. `BPM=--` indica que a estimativa está indisponível. |
| `referencia` | Valor de base aprendido pelo algoritmo em repouso e usado para avaliar alterações do ritmo. |
| `arranque` | Fase inicial do algoritmo. Passa a `concluido` após **10 s**. |
| `Hz` | Taxa calculada a partir da diferença no número de amostras e do tempo entre relatórios. |
| `amostras` | Número acumulado de leituras do ADC desde o arranque. |
| `lacunas` | Número acumulado de intervalos **superiores a 20 ms** entre duas amostras consecutivas. |

`sinal=valido` pode aparecer com `BPM=--`. A validação do sinal avalia as amostras do ADC. A estimativa de BPM requer picos detetados com intervalos aceitáveis e fica indisponível, por exemplo, depois de **2,5 s** sem um pico detetado. [Configuração do wearable](../../wearable/src/headers/config.h)

## Resultados de 25 de novembro de 2026

**O ensaio de aquisição ficou concluído.** Na captura entre **16:38:23 e 16:38:31**, a taxa manteve-se em **200,0 Hz**, sem lacunas registadas. O firmware classificou o sinal como válido durante todo o excerto e apresentou estimativas de BPM de forma intermitente.

| Indicador | Resultado observado |
| --- | --- |
| Amostragem | **11 800 a 13 400 amostras**, com incrementos de 200 por linha e `lacunas=0`. |
| Estado do sinal e arranque | `sinal=valido` e `arranque=concluido` em todas as linhas da captura. |
| Estimativa de BPM | **109**, **89**, **89** e **98 BPM**, com cinco linhas consecutivas a mostrar `BPM=--` entre as duas últimas estimativas. |
| Referência aprendida | **120 BPM** durante o excerto. |

```text
16:38:23.188 -> ECG sinal=valido | BPM=109 | referencia=120 | arranque=concluido | 200.0 Hz | amostras=11800 lacunas=0
16:38:26.183 -> ECG sinal=valido | BPM=-- | referencia=120 | arranque=concluido | 200.0 Hz | amostras=12400 lacunas=0
16:38:31.144 -> ECG sinal=valido | BPM=98 | referencia=120 | arranque=concluido | 200.0 Hz | amostras=13400 lacunas=0
```

A captura confirma a cadência da aquisição e documenta a disponibilidade intermitente dos BPM. O grupo confirmou a leitura ECG/BPM em operação nos ensaios funcionais/físicos do protótipo. Esta confirmação não acrescenta uma margem quantitativa de erro ou uma certificação clínica. Para reproduzir um estímulo de teste do evento experimental, deixa estabilizar a referência a **60 BPM** e muda o simulador para **110 BPM**. O critério de alteração sustentada exige uma diferença de pelo menos **35 BPM** durante **15 s** na estimativa do firmware.
