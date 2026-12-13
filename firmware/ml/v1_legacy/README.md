# V1 histórico — baseline das gravações de 9 de dezembro

> Registo histórico do baseline V1 anterior ao modelo instalado V2.1a. Preservam-se métricas, contrato de 19 features e instruções dessa fase; consultar o [pipeline atual](../README.md) e a [validação atual](../../../docs/validation.md).

Este treino histórico produziu o antigo modelo V1 de 19 features. O wearable usa agora V2.1a de 18 features; este treino não altera o firmware. O header `resultado/fall_model.h` e o modelo `resultado/fall_model.joblib` foram ajustados às 85 gravações disponíveis. `resultado/resultados.json` contém parâmetros, versões, métricas por pessoa e gravação e hashes dos CSV. O ficheiro de resultados contém nomes de participantes; trate-o como dado local.

## Calibração e contrato

Os logs indicam que os CSV foram gravados com 1650 mV e 330 mV/g nos três eixos. O utilizador confirmou que foram usados o mesmo sensor e alimentação da calibração medida. Em memória, sem mudar os CSV, o treino aplica por eixo `(g_nominal * 330 + 1650 - zero_medido) / sens_medido`, com zeros `{1644.127, 1616.073, 1736.710}` mV e sensibilidades `{320.862, 323.142, 318.080}` mV/g. A precisão está limitada pelo arredondamento dos g registados. O wearable foi atualizado com estes coeficientes; confirme a mesma montagem, sensor e alimentação.

O modelo tem 60 árvores desde o treino, 19 características, 100 Hz, 200 amostras e sem clipping. A avaliação percorre cada gravação de 25 em 25 amostras, com limiar de probabilidade 0,8 e pico mínimo de 2 g, como no motor atual. As janelas positivas de treino são selecionadas por pico >= 2 g, por não haver anotações temporais independentes. As janelas negativas usam o rótulo da gravação.

## Resultados

Avaliação leave-one-person-out: em cada ronda o modelo é treinado apenas com uma pessoa e testado na outra. Uma gravação `fall` conta como detetada se tiver pelo menos uma janela positiva. Cada ficheiro começa com a janela vazia e a contagem de alertas usa um cooldown aproximado de 5 s; não é uma simulação integral do gestor de eventos do wearable.

| Pessoa de teste | Quedas detetadas | Gravações negativas com alerta | Alertas negativos | Tempo negativo |
|---|---:|---:|---:|---:|
| P1 | 9/9 | 1/32 | 1 | 478,72 s |
| P2 | 15/16 | 0/28 | 0 | 395,92 s |

A taxa descritiva é aproximadamente 7,52 e 0 alertas/h, respetivamente. A duração negativa curta e segmentada torna esta extrapolação muito incerta. Como não há tempos anotados dos eventos, detetar uma janela em cada ficheiro não garante que o alerta coincidiu com a queda, e não permite medir latência. Dois participantes não comprovam generalização. As avaliações usam dois modelos de validação; o candidato final foi treinado posteriormente com todos os dados e não dispõe de um teste final independente. Os limiares foram mantidos como no firmware anterior, sem os afinar nestas avaliações.

A paridade do modelo final Python/C++ foi verificada nas 3526 janelas de fluxo: diferenças de features dentro de `atol=1e-4, rtol=1e-5`, diferença máxima de probabilidade aproximadamente 1,11e-7 e nenhuma decisão diferente no limiar 0,8. Esta verificação nativa não substitui testes na placa nem validação funcional do sistema.

## Reprodução histórica

Instale o ambiente do [guia ML](../README.md) com [requirements.txt](../requirements.txt). Na raiz do projeto, com `g++` no PATH:

```sh
python firmware/ml/v1_legacy/treinar.py --compiler g++
```

O script usa os CSV e logs privados em `firmware/ml/datasets/v1` e substitui `resultado/` ao voltar a correr. O baseline `resultado/fall_model.joblib` é carregado pelo benchmark V2: não o substitua sem decidir atualizar essa referência. `fall_detector.py`, `export_model.py` e `fall_features.h` são os módulos antigos consolidados numa única pasta; o header de features C++ continua necessário à paridade histórica de 19 features.

A árvore aninhada e os demonstradores antigos foram retirados da estrutura atual. As auditorias de 8 de dezembro são registos históricos, com hashes e métricas dos inputs dessa data; não descrevem o modelo atualmente instalado. Para treino e paridade atuais, consultar [V2.1a](../v2/README.md).
