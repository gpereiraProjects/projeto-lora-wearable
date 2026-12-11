# Modelo experimental com as gravações de 9 de dezembro

Este treino produziu o modelo integrado no wearable, agora ativado em modo experimental para ensaios; o treino em si não altera o firmware. O header `resultado/fall_model.h` e o modelo `resultado/fall_model.joblib` foram ajustados às 85 gravações disponíveis. `resultado/resultados.json` contém parâmetros, versões, métricas por pessoa e gravação e hashes dos CSV. O ficheiro de resultados contém nomes de participantes; trate-o como dado local.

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

## Reprodução

Com Python 3.12 e um compilador C++ disponíveis, na raiz do projeto:

```powershell
python -m venv "$env:TEMP\guardian-treino-venv"
& "$env:TEMP\guardian-treino-venv\Scripts\python.exe" -m pip install numpy==2.5.5 scipy==1.18.1 scikit-learn==1.9.1 joblib==1.6.0
& "$env:TEMP\guardian-treino-venv\Scripts\python.exe" -B firmware/calibracao/treino/treinar.py --compiler 'C:/msys64/ucrt64/bin/g++.exe'
```

Ajuste o caminho do compilador. O script lê os CSV e os logs de `firmware/calibracao/training_data/data`, exige a calibração nominal e ausência de perdas reportadas, e substitui os ficheiros em `treino/resultado` ao voltar a correr. Guarde os resultados anteriores se forem necessários. A validação numérica do exportador é feita separadamente pelo teste nativo do próprio script.

## Ensaios restantes

Rever o falso alerta e a queda não detetada nos resultados por gravação. O header e os coeficientes medidos foram integrados no wearable e os testes golden foram atualizados. Testar a paridade e o funcionamento na placa; o modo 2 está ativado para ensaios e o modo 1 pode ser selecionado para observação em sombra. Este conjunto limitado não permite considerar o modo 2 validado nem substituir a avaliação de segurança e funcionalidade na placa.

