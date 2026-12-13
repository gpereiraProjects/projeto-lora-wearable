# ADXL335 — resumo técnico

O **ADXL335** é um acelerómetro analógico de três eixos (X, Y e Z), usado para medir aceleração estática — incluindo a gravidade — e movimento/dinâmica. A saída é uma tensão analógica por eixo; não tem interface I²C nem SPI.

## Valores principais

| Parâmetro               | Valor                                                                      |
| ---                     | ---                                                                        |
| Intervalo de medição    | ±3 g, aproximadamente, em cada eixo                                        |
| Alimentação recomendada | 1,8–3,6 V                                                                  |
| Consumo típico          | 350 µA                                                                     |
| Sensibilidade típica    | 300 mV/g com alimentação de 3 V                                            |
| Saída a 0 g             | Cerca de metade da alimentação (1,5 V a 3 V)                               |
| Largura de banda        | Ajustável com condensadores externos: 0,5–1600 Hz em X/Y e 0,5–550 Hz em Z |
| Temperatura de operação | −40 a +85 °C                                                               |

Os valores de sensibilidade e saída a 0 g são típicos e variam entre unidades e com a alimentação. Como aproximação, a aceleração de um eixo pode ser calculada por:

`aceleração (g) = (tensão medida − tensão de 0 g) / sensibilidade`

Para a sensibilidade nominal de 300 mV/g, usar `0,300 V/g`; para maior precisão, calibrar o módulo montado.

## Notas importantes

- Ligar `X`, `Y` e `Z` a entradas analógicas compatíveis com a tensão de saída. **Não alimentar nem ligar as saídas a 5 V** sem confirmar os limites do módulo e do microcontrolador.
- A sensibilidade varia com a tensão de alimentação; uma referência ADC estável e calibração melhoram a leitura.
- Os condensadores externos definem a largura de banda e ajudam a filtrar ruído. Para deteção de movimentos lentos, escolher uma banda baixa adequada à aplicação.
- Em repouso, a gravidade aparece projetada nos eixos conforme a orientação do sensor. É necessário considerar a orientação, o offset e a calibração; uma medição isolada não identifica por si só uma queda.
- Verificar o pinout e os componentes da placa breakout específica: módulos comerciais podem diferir do componente ADXL335 nu.

## Enquadramento neste projeto

O firmware lê X/Y/Z nos GPIO4/34/39 a 100 Hz nominais e usa a calibração medida em seis orientações, com zeros `{1644.127, 1616.073, 1736.710}` mV e sensibilidades `{320.862, 323.142, 318.080}` mV/g, conforme `config.h`. Não usa os 1650 mV/330 mV/g nominais na conversão atual. A atenuação é `ADC_11db`; eixos fora de 100–3200 mV são rejeitados antes da heurística e do ML, sem clipping. O grupo reportou repouso estável, rejeição de pousagens/sentar/saltos e deteção de queda na placa com V2.1a, inferência aproximadamente 0,6 ms e `acc_gaps=0` nos excertos observados. [Pinagem](../wiring.md) · [Calibração atual](../../docs/validation.md#calibração-e-contrato-adc) · [Ensaios e limites](../../docs/validation.md#validação-física-do-v21a-na-placa).

Para especificações elétricas completas, consultar a [ficha técnica do ADXL335 da Analog Devices](https://www.analog.com/media/en/technical-documentation/data-sheets/ADXL335.pdf).
