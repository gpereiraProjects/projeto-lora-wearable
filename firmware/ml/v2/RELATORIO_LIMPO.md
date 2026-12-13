# Benchmark offline dos dados limpos

> Registo histórico do benchmark limpo anterior ao treino final V2.1a. Preservam-se os resultados dessa execução; consultar o [guia atual](README.md) e a [validação consolidada](../../../docs/validation.md).

O CSV contínuo ficou fora do treino e da escolha de limiar. Holdout de P3 por ficheiro/classe (semente 42); validação interna agrupada por gravação. No LOPO de P3, todos os seus ficheiros episódicos são teste; o treino exclui também os ficheiros do holdout. Os resultados de LOPO de P3 e do holdout sobrepõem-se. A baseline de P1 e P2 não é LOPO genuíno, pois o modelo de produção foi treinado com gravações dessas pessoas. Os limiares da baseline são fixos em 0,8.

Uma queda é detetada se houver pelo menos um alerta no ficheiro; sem anotação temporal completa isto não prova a deteção da queda específica. Os falsos alertas são contagens de eventos simulados com cooldown de 5 s; FA/h usa a duração efetiva de ficheiros negativos. Os tempos abaixo referem-se ao fim da janela que gera o alerta ou à melhor janela candidata de uma queda falhada, não ao instante do pico.

## LOPO por pessoa

| Pessoa | Variante | Limiar | Quedas detetadas | Normais | Amortecidas | Falsos alertas |
| --- | --- | --- | --- | --- | --- | --- |
| P3 | baseline_1 | 0.8 | 18/18 | 15/15 | 3/3 | 16 |
| P3 | baseline_2 | 0.8 | 16/18 | 13/15 | 3/3 | 11 |
| P3 | V1_1 | 0.8 | 17/18 | 14/15 | 3/3 | 12 |
| P3 | V1_2 | 0.8 | 16/18 | 13/15 | 3/3 | 7 |
| P3 | V2_1 | 0.5 | 13/18 | 12/15 | 1/3 | 6 |
| P3 | V2_2 | 0.5 | 13/18 | 12/15 | 1/3 | 4 |
| P1 | baseline_1 | 0.8 | 9/9 | 9/9 | 0/0 | 0 |
| P1 | baseline_2 | 0.8 | 9/9 | 9/9 | 0/0 | 0 |
| P1 | V1_1 | 0.8 | 9/9 | 9/9 | 0/0 | 0 |
| P1 | V1_2 | 0.8 | 9/9 | 9/9 | 0/0 | 0 |
| P1 | V2_1 | 0.5 | 9/9 | 9/9 | 0/0 | 1 |
| P1 | V2_2 | 0.5 | 9/9 | 9/9 | 0/0 | 0 |
| P2 | baseline_1 | 0.8 | 16/16 | 16/16 | 0/0 | 0 |
| P2 | baseline_2 | 0.8 | 16/16 | 16/16 | 0/0 | 0 |
| P2 | V1_1 | 0.7 | 16/16 | 16/16 | 0/0 | 0 |
| P2 | V1_2 | 0.6 | 16/16 | 16/16 | 0/0 | 0 |
| P2 | V2_1 | 0.5 | 16/16 | 16/16 | 0/0 | 7 |
| P2 | V2_2 | 0.5 | 16/16 | 16/16 | 0/0 | 5 |

## Holdout e contínuo

| Variante | Limiar | Quedas | table_place | table_rest | lie_down | sit_hard | wear_handle | daily | FA/h episódico | FA/h diário | table_rest med/max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline_1 | 0.8 | 5/5 | 3 | 0 | 0 | 1 | 2 | 2 | 100.237 | 19.840 | 0.723/0.732 |
| baseline_2 | 0.8 | 4/5 | 2 | 0 | 0 | 1 | 2 | 1 | 83.531 | 9.920 | 0.723/0.732 |
| V1_1 | 0.6 | 5/5 | 0 | 0 | 0 | 1 | 1 | 3 | 33.412 | 29.760 | 0.011/0.011 |
| V1_2 | 0.5 | 5/5 | 0 | 0 | 0 | 1 | 0 | 3 | 16.706 | 29.760 | 0.011/0.011 |
| V2_1 | 0.5 | 5/5 | 0 | 0 | 0 | 2 | 0 | 1 | 33.412 | 9.920 | 0.318/0.330 |
| V2_2 | 0.5 | 5/5 | 0 | 0 | 0 | 0 | 0 | 1 | 0.000 | 9.920 | 0.318/0.330 |

## Importância das features V2

| Feature | Importância |
| --- | --- |
| cos_angle_pre_post | 0.298 |
| cos_angle_start_end | 0.232 |
| mag_max | 0.068 |
| mag_mean | 0.050 |
| post_mag_mean | 0.045 |
| impact_energy | 0.044 |
| mag_range | 0.038 |
| post_vec_std | 0.035 |
| mag_min | 0.030 |
| vec_std_total | 0.028 |

## Todas as quedas falhadas por avaliação

Para cada falha apresenta-se a janela candidata de maior score; se nenhuma passa a guarda, apresenta-se a janela de maior score com guarda=Não. Os scores e as features são específicos do modelo e da janela.

| Avaliação | Variante | Ficheiro | Notas | t fim (s) | Score | Pico g | idx | cos pré/pós | freefall | largura | energia | Guarda |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| holdout | baseline_2 | fall__P3__20261212_210220.csv | queda frente | 5.990 | 0.850 | 5.919 | 6 | 0.822 | 0 | 20 | 6.255 | Sim |
| LOPO P3 | baseline_2 | fall__P3__20261212_210220.csv | queda frente | 5.990 | 0.850 | 5.919 | 6 | 0.822 | 0 | 20 | 6.255 | Sim |
| LOPO P3 | baseline_2 | fall__P3__20261212_210239.csv | queda frente | 5.740 | 0.944 | 3.414 | 0 | -0.032 | 0 | 11 | 1.702 | Sim |
| LOPO P3 | V1_1 | fall__P3__20261212_210220.csv | queda frente | 5.990 | 0.712 | 5.919 | 6 | 0.822 | 0 | 20 | 6.255 | Sim |
| LOPO P3 | V1_2 | fall__P3__20261212_210220.csv | queda frente | 5.990 | 0.712 | 5.919 | 6 | 0.822 | 0 | 20 | 6.255 | Sim |
| LOPO P3 | V1_2 | fall__P3__20261212_210239.csv | queda frente | 5.740 | 0.913 | 3.414 | 0 | -0.032 | 0 | 11 | 1.702 | Sim |
| LOPO P3 | V2_1 | fall__P3__20261212_210220.csv | queda frente | 4.990 | 0.484 | 5.919 | 106 | 0.248 | 27 | 20 | 4.525 | Sim |
| LOPO P3 | V2_1 | fall__P3__20261212_210239.csv | queda frente | 4.490 | 0.402 | 6.046 | 119 | 0.305 | 31 | 21 | 5.012 | Sim |
| LOPO P3 | V2_1 | fall__P3__20261212_210253.csv | queda frente | 4.990 | 0.428 | 6.120 | 36 | -0.137 | 28 | 21 | 5.743 | Sim |
| LOPO P3 | V2_1 | fall__P3__20261212_211046.csv | queda amortecida | 5.240 | 0.184 | 2.907 | 39 | 0.878 | 0 | 5 | 0.398 | Sim |
| LOPO P3 | V2_1 | fall__P3__20261212_211101.csv | queda amortecida | 4.740 | 0.460 | 2.993 | 113 | 0.682 | 0 | 6 | 0.448 | Sim |
| LOPO P3 | V2_2 | fall__P3__20261212_210220.csv | queda frente | 4.990 | 0.484 | 5.919 | 106 | 0.248 | 27 | 20 | 4.525 | Sim |
| LOPO P3 | V2_2 | fall__P3__20261212_210239.csv | queda frente | 4.490 | 0.402 | 6.046 | 119 | 0.305 | 31 | 21 | 5.012 | Sim |
| LOPO P3 | V2_2 | fall__P3__20261212_210253.csv | queda frente | 4.990 | 0.428 | 6.120 | 36 | -0.137 | 28 | 21 | 5.743 | Sim |
| LOPO P3 | V2_2 | fall__P3__20261212_211046.csv | queda amortecida | 5.240 | 0.184 | 2.907 | 39 | 0.878 | 0 | 5 | 0.398 | Sim |
| LOPO P3 | V2_2 | fall__P3__20261212_211101.csv | queda amortecida | 4.740 | 0.460 | 2.993 | 113 | 0.682 | 0 | 6 | 0.448 | Sim |

## Todos os alertas no contínuo

| Variante | Ficheiro | t fim (s) | Score | Pico g | idx | cos pré/pós | freefall | largura | energia |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline_1 | daily_continuous__P3__20261212_212203.csv | 15.490 | 0.825 | 2.274 | 61 | 0.975 | 0 | 1 | 0.072 |
| baseline_1 | daily_continuous__P3__20261212_212203.csv | 49.490 | 0.882 | 3.073 | 138 | 0.400 | 2 | 9 | 0.767 |
| baseline_2 | daily_continuous__P3__20261212_212203.csv | 49.740 | 0.906 | 3.073 | 113 | 0.386 | 2 | 9 | 0.767 |
| V1_1 | daily_continuous__P3__20261212_212203.csv | 48.990 | 0.602 | 3.073 | 188 | 0.807 | 2 | 9 | 0.782 |
| V1_1 | daily_continuous__P3__20261212_212203.csv | 86.740 | 0.637 | 2.446 | 75 | 0.990 | 0 | 2 | 0.147 |
| V1_1 | daily_continuous__P3__20261212_212203.csv | 230.490 | 0.603 | 2.414 | 174 | 0.862 | 0 | 3 | 0.146 |
| V1_2 | daily_continuous__P3__20261212_212203.csv | 49.240 | 0.594 | 3.073 | 163 | 0.544 | 2 | 9 | 0.767 |
| V1_2 | daily_continuous__P3__20261212_212203.csv | 86.740 | 0.637 | 2.446 | 75 | 0.990 | 0 | 2 | 0.147 |
| V1_2 | daily_continuous__P3__20261212_212203.csv | 230.740 | 0.650 | 2.414 | 149 | 0.746 | 0 | 3 | 0.146 |
| V2_1 | daily_continuous__P3__20261212_212203.csv | 50.240 | 0.610 | 3.073 | 63 | 0.386 | 2 | 9 | 0.767 |
| V2_2 | daily_continuous__P3__20261212_212203.csv | 50.490 | 0.793 | 3.073 | 38 | 0.289 | 0 | 9 | 0.767 |

Os resultados completos, parâmetros, ficheiros, hashes, detalhes dos falsos positivos e grelha de validação estão em `resultado_limpo/resultados.json`. As features físicas calculadas para a autópsia da baseline e V1 são descritivas; esses modelos usam outras features.
