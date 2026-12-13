# Experiência offline — Passo 2C

> Registo histórico da experiência intermédia anterior ao candidato V2.1a instalado. As métricas e conclusões abaixo pertencem a essa fase; consultar o [guia atual](README.md) e a [validação consolidada](../../../docs/validation.md).

Os modelos e resultados são experimentais. O firmware C++ e o modelo anterior não foram substituídos. O holdout P3 e `daily_continuous` não são usados em nenhum treino, validação interna ou LOPO; a avaliação LOPO usa apenas o conjunto de desenvolvimento. Todas as divisões são por ficheiro. O baseline já foi treinado nas gravações antigas de P1 e P2: os resultados baseline para essas pessoas são **dentro da amostra**, não LOPO independente. Confirme se os identificadores correspondem a três pessoas distintas.

**Etiquetas e limites:** cada ficheiro `fall` conta como uma queda e qualquer alerta nesse ficheiro como deteção. Não existem anotações de eventos suficientes para medir recall por evento ou latência. As taxas por hora usam durações dos ficheiros negativos e cooldown reiniciado por ficheiro; não simulam o gestor de eventos, o fallback, alertas cardíacos, nem condições reais de utilização.

## Casos iniciais

- `fall__P3__20261212_190838.csv`: duração 6.008 s, pico 3.033 g na amostra 227 (2.270 s); mínimo pré-pico 0.059 g. Score máximo baseline 0.768 em 17 janelas; 9 com pico ≥2 g e nenhuma com score ≥0,8.
- Média das primeiras 40 amostras tem norma 0.348 g; a das últimas, 0.901 g. O ângulo matemático entre as médias é 29.3°, mas a primeira média não está próxima de 1 g, pelo que não comprova orientação estática inicial.
- `daily_continuous`: 54.45% das amostras têm |ax|≤0,2 g e 0.56% têm 0,8≤ax≤1,2 g. Sem anotações, estes dados não distinguem tempo pousado de montagem diferente.

## Protocolo

- 85 gravações antigas: conversão nominal→medida; v2: valores já calibrados, sem reconversão. Classes conhecidas explicitamente; dados v2 são verificados quanto à validade, tempo, sequência e metadados.
- Três gravações com menos de 200 amostras foram excluídas:
  - `table_place__P3__20261212_182515.csv` — 192 amostras.
  - `table_place__P3__20261212_182724.csv` — 182 amostras.
  - `table_place__P3__20261212_183228.csv` — 167 amostras.
- Divisão com semente 42: cerca de 30% dos ficheiros episódicos de P3 por classe para holdout; restante P3 e as gravações antigas no desenvolvimento. O bloco diário é exclusivamente teste.
- Dentro de cada treino, validação interna com `StratifiedGroupKFold` de 3 folds por ficheiro. Limiar escolhido por regra 1 ou 2, entre 0,5/0,6/0,7/0,8/0,9, minimizando a soma da proporção de ficheiros de queda sem deteção e de negativos com alerta; empates escolhem o limiar maior. Não é uma otimização direta de falsos alarmes/hora.
- Modelos retreinados: 60 árvores, profundidade máxima 10, folhas mínimas 3, pesos equilibrados; até 40 janelas negativas por ficheiro, distribuídas uniformemente. A variante física treina apenas candidatos com pico ≥2 g e índice entre 25 e 145; a mesma guarda é aplicada na decisão.
- Intervalos das features físicas são inclusivos. Cosseno é 0 quando uma média vetorial tem norma inferior a 1e-6 g. Uma regra de duas janelas exige janelas positivas adjacentes a 250 ms; após cada alerta, o contador reinicia e há cooldown de 5 s por ficheiro.

## Holdout por ficheiro e diário

| Modelo / confirmação | Limiar | Quedas detetadas | table_place | table_rest | lie_down | sit_hard | wear_handle | Daily | FA/h holdout episódico | FA/h daily | Score table_rest mediana / máximo |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| baseline / 1 | 0.80 | 4/4 | 2 | 0 | 2 | 0 | 2 | 6 | 107.92 | 44.90 | 0.604 / 0.617 |
| baseline / 2 | 0.80 | 3/4 | 1 | 0 | 1 | 0 | 2 | 6 | 71.95 | 44.90 | 0.604 / 0.617 |
| V1 / 1 | 0.60 | 4/4 | 0 | 0 | 1 | 2 | 2 | 7 | 89.94 | 52.38 | 0.000 / 0.013 |
| V1 / 2 | 0.50 | 4/4 | 0 | 0 | 1 | 2 | 2 | 6 | 89.94 | 44.90 | 0.000 / 0.013 |
| V2 / 1 | 0.50 | 3/4 | 0 | 0 | 1 | 0 | 1 | 4 | 35.97 | 29.93 | 0.273 / 0.309 |
| V2 / 2 | 0.50 | 3/4 | 0 | 0 | 0 | 0 | 0 | 4 | 0.00 | 29.93 | 0.273 / 0.309 |

Os valores por classe são números de alertas, não de janelas. Holdout episódico: 4 ficheiros de queda e 28 negativos, com cerca de 200 s negativos. Diário: um ficheiro negativo de cerca de 481 s. As regras com limiares diferentes foram afinadas separadamente, pelo que a diferença entre 1 e 2 janelas não mede só o efeito da confirmação. Os scores `table_rest` incluem janelas fora da guarda de pico; representam a saída bruta do modelo.

## LOPO por pessoa — somente desenvolvimento

| Pessoa em teste | Baseline 1 / 2 | V1 1 / 2 | V2 1 / 2 |
|---|---:|---:|---:|
| P1 | 9/9 / 9/9 | 9/9 / 7/9 | 8/9 / 9/9 |
| P2 | 16/16 / 16/16 | 16/16 / 15/16 | 16/16 / 16/16 |
| P3 | 10/11 / 9/11 | 9/11 / 8/11 | 1/11 / 1/11 |

LOPO dos modelos V1/V2 usa limiar escolhido em validação interna exclusivamente nos participantes de treino desse fold. As métricas da baseline para P1/P2 não são independentes, pois essas gravações participaram no treino do modelo fixo.

## Top 10 da variante física

| Feature | Importância |
|---|---:|
| `cos_angle_pre_post` | 23.18% |
| `cos_angle_start_end` | 15.15% |
| `freefall_samples` | 7.92% |
| `impact_width` | 7.32% |
| `mag_mean` | 6.71% |
| `impact_energy` | 6.33% |
| `mag_max` | 5.61% |
| `post_vec_std` | 5.16% |
| `min_pre_peak` | 3.79% |
| `mag_range` | 3.38% |

Importâncias são as importâncias internas da floresta ajustada ao conjunto de desenvolvimento; não indicam causalidade nem desempenho independente.

## Erros por ficheiro no holdout episódico

A linha indica a primeira janela que originou alerta. Na queda perdida, indica a janela candidata de maior score; para a regra de duas janelas uma janela individual acima do limiar não significa confirmação.

| Modelo / confirmação | Tipo | Ficheiro | Pico, g | Score | Índice pico |
|---|---|---|---:|---:|---:|
| baseline / 1 | Falso positivo | `lie_down__P3__20261212_184430.csv` | 2.182 | 0.822 | 185 |
| baseline / 1 | Falso positivo | `lie_down__P3__20261212_184729.csv` | 2.458 | 0.899 | 142 |
| baseline / 1 | Falso positivo | `table_place__P3__20261212_182318.csv` | 2.005 | 0.823 | 53 |
| baseline / 1 | Falso positivo | `table_place__P3__20261212_183044.csv` | 2.494 | 0.805 | 176 |
| baseline / 1 | Falso positivo | `wear_handle__P3__20261212_183328.csv` | 4.254 | 0.860 | 198 |
| baseline / 1 | Falso positivo | `wear_handle__P3__20261212_184003.csv` | 2.114 | 0.857 | 195 |
| baseline / 2 | Falso positivo | `lie_down__P3__20261212_184729.csv` | 2.458 | 0.899 | 117 |
| baseline / 2 | Falso positivo | `table_place__P3__20261212_183044.csv` | 2.494 | 0.818 | 151 |
| baseline / 2 | Falso positivo | `wear_handle__P3__20261212_183328.csv` | 4.254 | 0.852 | 173 |
| baseline / 2 | Falso positivo | `wear_handle__P3__20261212_184003.csv` | 3.706 | 0.933 | 180 |
| baseline / 2 | Queda não detetada | `fall__P3__20261212_191043.csv` | 2.030 | 0.839 | 5 |
| V1 / 1 | Falso positivo | `lie_down__P3__20261212_184729.csv` | 2.458 | 0.604 | 142 |
| V1 / 1 | Falso positivo | `sit_hard__P3__20261212_185123.csv` | 4.365 | 0.623 | 34 |
| V1 / 1 | Falso positivo | `sit_hard__P3__20261212_185144.csv` | 3.527 | 0.677 | 13 |
| V1 / 1 | Falso positivo | `wear_handle__P3__20261212_183328.csv` | 4.254 | 0.774 | 198 |
| V1 / 1 | Falso positivo | `wear_handle__P3__20261212_184003.csv` | 3.706 | 0.903 | 180 |
| V1 / 2 | Falso positivo | `lie_down__P3__20261212_184729.csv` | 2.458 | 0.657 | 117 |
| V1 / 2 | Falso positivo | `sit_hard__P3__20261212_185123.csv` | 4.365 | 0.623 | 34 |
| V1 / 2 | Falso positivo | `sit_hard__P3__20261212_185144.csv` | 3.527 | 0.583 | 38 |
| V1 / 2 | Falso positivo | `wear_handle__P3__20261212_183328.csv` | 4.254 | 0.733 | 173 |
| V1 / 2 | Falso positivo | `wear_handle__P3__20261212_184003.csv` | 3.706 | 0.791 | 155 |
| V2 / 1 | Falso positivo | `lie_down__P3__20261212_184729.csv` | 2.458 | 0.560 | 42 |
| V2 / 1 | Falso positivo | `wear_handle__P3__20261212_184003.csv` | 3.706 | 0.658 | 30 |
| V2 / 1 | Queda não detetada | `fall__P3__20261212_190734.csv` | 3.299 | 0.367 | 73 |
| V2 / 2 | Queda não detetada | `fall__P3__20261212_190734.csv` | 3.299 | 0.367 | 73 |

## Alertas no diário reservado

O único ficheiro é `daily_continuous__P3__20261212_185604.csv`. O detalhe é a primeira janela que originou alerta; a coluna alertas inclui todos os alertas simulados no ficheiro.

| Modelo / confirmação | Alertas | Pico, g | Score | Índice pico |
|---|---:|---:|---:|---:|
| baseline / 1 | 6 | 2.104 | 0.836 | 64 |
| baseline / 2 | 6 | 2.104 | 0.829 | 39 |
| V1 / 1 | 7 | 2.104 | 0.787 | 64 |
| V1 / 2 | 6 | 2.104 | 0.844 | 39 |
| V2 / 1 | 4 | 2.104 | 0.550 | 64 |
| V2 / 2 | 4 | 2.104 | 0.533 | 39 |

Os detalhes por ficheiro, as grelhas de validação, os hashes dos dados e todos os folds estão em `resultado/resultados.json`. O ficheiro contém identificadores de participantes.

## Conclusão

A variante física com duas janelas não produziu alertas nos 200 s negativos episódicos de holdout, mas perdeu 1/4 quedas e produziu 4 alertas no diário. Na avaliação por pessoa, quando P3 ficou fora do treino, detetou apenas 1/11 ficheiros de queda de desenvolvimento com cada regra. Não há evidência suficiente para integrar esta variante no wearable. As taxas e diferenças são muito incertas, dada a curta duração e a divisão limitada.
