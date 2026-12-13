# Auditoria do modelo de deteção de quedas — LoRa Guardian

> Registo histórico de 8 de dezembro de 2026. A árvore de ML foi posteriormente consolidada em `firmware/ml/`; os nomes, hashes e métricas do inventário abaixo descrevem os inputs dessa data. Para o estado atual, consultar o [guia ML](../../../firmware/ml/README.md). O utilitário `audit.py` foi adaptado à hierarquia atual e permite indicar dados/modelo/header por CLI; uma nova execução não reproduz automaticamente os inputs históricos.

Data: 8 de dezembro de 2026. Firmware de referência: branch `main`, commit `85224b527b4a12b618d4c0402a6a973286dd0d73`. A pasta do modelo estava por adicionar ao Git. Não se alterou o modelo recebido nem o firmware de produção.

## 1. Decisão técnica

**Recomendação (b): recolher um novo dataset com o ADXL335 montado, calibrado e adquirido pelo wearable final antes de ativar o classificador como origem de alarmes.** É possível aproveitar o modelo e a extração de features para uma experiência em modo sombra. O clipping não destrói a separação deste pequeno dataset, mas também não demonstra robustez no contexto de trabalho.

Há uma correção importante ao pressuposto inicial: **`esp32_adxl345.ino` já contém código para ADXL335 analógico**, com `analogReadMilliVolts()`. Não utiliza ADXL345, I²C/SPI de acelerómetro ou bibliotecas desse sensor. O título Python e o nome do ficheiro estão desatualizados. Isto demonstra a aquisição prevista no código entregue; **não prova qual foi o sensor efetivamente usado para recolher os CSVs**, pois faltam metadados de hardware/calibração.

| Área | Resultado | Consequência |
| --- | --- | --- |
| Features Python ↔ C++ | Paridade numérica em 906 casos de CSVs, originais e com clipping | Extração aproveitável; falta ensaio na placa |
| Modelo Python ↔ C++ | C corresponde às primeiras 60 das 300 árvores do `.joblib` | Comparar e validar explicitamente o artefacto de 60 árvores |
| Validação original | Uma pessoa; split aleatório de janelas sobrepostas | Leakage efetivo entre treino e teste |
| Dataset | 10 quedas e 3 marchas, todas de `ana` | Cobertura insuficiente de pessoas e atividades sem queda |
| Clipping ±3g | Todas as gravações de queda afetadas; 23/5008 amostras | Não confundir poucas amostras com pouco efeito nas features de pico |
| Portabilidade para wearable | Frequência e unidades compatíveis; pinagem do detetor autónomo incompatível | Reutilizar funções puras, não copiar o sketch |
| Recursos | Modelo exportado: 3384 B de tabelas; buffers: 4800 B | Integração viável em princípio; CPU/energia exigem medição |

## 2. Inventário e versão de referência

O caminho real inclui uma pasta adicional: `firmware/FallDetectionModel/FallDetectionModel/`. Nas secções seguintes, `M/` representa esse diretório.

| Caminho em M/ | Papel | Comparação |
| --- | --- | --- |
| `fall_detector.py` | Recolha, features, treino e execução Python | Idêntico à cópia em `esp32_fall_detector_a/` |
| `export_model.py` | Exportação de árvores para C++ | Idêntico à cópia em `esp32_fall_detector_a/` |
| `fall_features.h` | 19 features em C++ | Idêntico à cópia em `esp32_fall_detector_a/` |
| `fall_model.joblib` | Random Forest Python, 221801 B | Idêntico à cópia em `esp32_fall_detector_a/` |
| `data/*.csv` | Único conjunto de dados fornecido | 13 ficheiros, sem cópia dentro do sketch |
| `esp32_fall_detector_a/esp32_fall_detector_a.ino` | Único sketch completo de inferência | ADXL335 analógico + OLED |
| `esp32_fall_detector_a/fall_model.h` | Modelo usado por esse sketch | Idêntico a `esp32_fall_detector/fall_model.h` |
| `esp32_fall_detector/` | Apenas `fall_model.h` | Não é uma aplicação completa |
| `esp32_adxl345/esp32_adxl345.ino` | Recolha analógica ADXL335 | Nome e comentários de pinagem inconsistentes |

A igualdade foi verificada por SHA-256, registado em [results.json](results.json). Não há duas versões diferentes entre os duplicados, nem evidência para atribuir uma ordem temporal. **Referência lógica proposta:** raiz M/ para treino/dataset e `esp32_fall_detector_a/` para o demonstrador autónomo. Não se apagaram nem reorganizaram ficheiros nesta auditoria.

Os scripts resolvem `data/`, `fall_model.joblib` e a saída predefinida relativamente ao diretório de execução, não ao próprio script. Executar treino dentro de `_a/` não encontra o dataset da raiz. Executar ali o exportador escreve por omissão em `_a/esp32_fall_detector/fall_model.h`, enquanto o sketch inclui `_a/fall_model.h`: risco de usar um header antigo. A futura organização deve ter uma única fonte e caminhos explícitos.

## 3. Modelo, dependências e recursos

### Modelo treinado

`RandomForestClassifier`, classes `[0, 1]` = não queda/queda, 19 entradas, sem scaler ou normalização aprendida.

| Hiperparâmetro | Valor confirmado no `.joblib` |
| --- | --- |
| `n_estimators` | 300 |
| `criterion` | `gini` |
| `class_weight` | `balanced` |
| `min_samples_leaf` / `min_samples_split` | 2 / 2 |
| `max_features` | `sqrt` |
| `max_depth` / `max_leaf_nodes` | `None` / `None` |
| `bootstrap` / `max_samples` | `True` / `None` |
| `random_state` / `n_jobs` | 0 / -1 |
| `oob_score` / `warm_start` | `False` / `False` |
| `ccp_alpha` / `min_impurity_decrease` | 0 / 0 |
| `min_weight_fraction_leaf` / `monotonic_cst` | 0 / `None` |

As 300 árvores têm 1302 nós. Profundidades observadas: 162 árvores de profundidade 1, 116 de profundidade 2, 21 de profundidade 3 e uma de profundidade 4. São árvores muito pequenas. Repetir `fit` com as 117 janelas atuais, os mesmos parâmetros e scikit-learn 1.9.1 produziu nós e valores idênticos nas 300 árvores: consistência forte entre código, CSVs e modelo fornecidos.

Python utiliza NumPy, scikit-learn, joblib e pyserial; SciPy é dependência do scikit-learn. O exportador usa NumPy/joblib. O C++ das features/modelo usa apenas matemática e tipos inteiros; não precisa de TensorFlow Lite, EloquentTinyML ou outra biblioteca de ML. O demonstrador acrescenta Arduino, Wire, Adafruit GFX e Adafruit SSD1306. A recolha analógica utiliza as APIs Arduino-ESP32.

### Exportação e memória

`export_model.py` exporta por omissão **as primeiras 60 árvores**, não uma destilação ou novo treino. Cada folha guarda a probabilidade da classe 1; a saída é a média das probabilidades, não uma votação binária das árvores. O exportador verifica apenas a floresta selecionada e não valida features calculadas em C++ nem o comportamento completo do sketch.

| Elemento | Tamanho |
| --- | ---: |
| `.joblib` no disco | 221801 B |
| Fonte `fall_model.h` | 5444 B, não confundir com Flash |
| 262 `FallNode`, 12 B cada | 3144 B |
| 60 offsets `uint32_t` | 240 B |
| Total das tabelas exportadas | **3384 B** |
| Exportação hipotética das 300 árvores, mesmas estruturas | 16824 B de tabelas |
| `ring[200][3]` + `win[200][3]` | **4800 B de RAM** |
| `feat[19]`, local | 76 B de stack |
| `mag[200]`, interno às features | 800 B de stack, além de escalares/alinhamento |
| Framebuffer SSD1306 128×64 do demonstrador | 1024 B, alocados pela biblioteca |

Compilou-se [resource_probe.cpp](resource_probe.cpp) para Xtensa ESP32, GCC 14.2.0, `-Os -fno-inline -fstack-usage`. Os `static_assert` confirmam o layout. O objeto contém 3384 B de tabelas em símbolos de leitura (`r`), 97 B para `fallPredict`, 877 B para `computeFeatures` e 21 B para o wrapper. Estes **995 B de código não incluem `sqrtf`, bibliotecas, alinhamento ou o restante firmware**; o consumo final de Flash depende do mapa de ligação.

Frames reportados pelo compilador: `computeFeatures` 912 B, `fallPredict` 32 B, wrapper com vetor de features 112 B. O caminho wrapper → features ocupa 1024 B nos frames listados, **sem contabilizar internamente `sqrtf`, contexto RTOS e restantes chamadas**. Não é uma medição de high-water mark da aplicação. As tabelas `static const` destinam-se a memória de leitura mapeada; confirmar localização no ELF/mapa final. Não existe alocação dinâmica na inferência.

## 4. Contrato temporal, unidades e features

| Parâmetro | Python / C++ |
| --- | --- |
| Frequência pressuposta | 100 Hz |
| Janela | 200 amostras = 2 s |
| Treino: marcha | Passo 100; overlap 50% |
| Treino: queda | Passo 25; overlap 87,5% |
| Execução contínua | Passo 25; quatro avaliações/s; overlap 87,5% |
| Pré-filtro | Máximo da magnitude na janela ≥2g |
| Alarme | Probabilidade ≥0,8 |
| Repetição | Python: cooldown 5 s; demonstrador: alerta visual ativo 5 s |
| Entradas | `ax,ay,az` em **g**, incluindo gravidade |

Não há conversão de m/s² no pipeline entregue. Dados em m/s² teriam de ser divididos por 9,80665 antes de aplicar este contrato. Os CSVs não contêm timestamps; a frequência real, jitter e perdas não podem ser comprovados a partir deles. O coletor calcula apenas a taxa média por duração solicitada.

Seja `m[i] = sqrt(ax²+ay²+az²)`, `p` o índice da **primeira** magnitude máxima e `a = min(p+25,199)`. A lista e ordem são iguais em Python e C++:

| Índice | Feature exata | Unidade |
| --- | --- | --- |
| 0 | média de `m[0:200]` | g |
| 1 | desvio-padrão populacional de `m` | g |
| 2 | máximo de `m` | g |
| 3 | mínimo de `m` | g |
| 4 | máximo menos mínimo de `m` | g |
| 5 | mínimo de `m[0:p+1]`, incluindo pico | g |
| 6 | máximo de `abs(diff(m))*100` | g/s |
| 7 | média de `abs(diff(m))*100`, 199 diferenças | g/s |
| 8 | desvio-padrão de `m[a:200]` se comprimento >5; senão zero | g |
| 9 | média de `m[a:200]` | g |
| 10, 11, 12 | médias de X, Y, Z nas 200 amostras | g |
| 13, 14, 15 | desvios-padrão populacionais de X, Y, Z | g |
| 16, 17, 18 | médias de X, Y, Z nas últimas 50 amostras | g |

O «jerk» é a derivada discreta do **módulo**, não a norma da derivada vetorial. As features por eixo dependem da orientação/fixação do wearable. O desvio pós-impacto pode tornar-se artificialmente zero quando o pico está no fim da janela; o modelo não exige uma observação pós-impacto de duração fixa.

O Python avalia pela primeira vez às 200 amostras. No sketch, `sinceEval` só aumenta quando `filled==WIN`, pelo que a primeira avaliação ocorre à amostra 224, e depois de 25 em 25. O replay contínuo desta auditoria usa essa fase do Arduino, sem concatenar gravações.

## 5. Paridade Python ↔ C++ executada

Compilou-se [native_parity.cpp](native_parity.cpp) com GCC nativo 16.2.0 e os **headers originais**, sem os traduzir para Python. Para cada caso, o executável recebeu 200×3 valores float32 e as features Python; devolveu as features C++, a probabilidade com features C++ e a probabilidade com features Python.

Casos: 117 janelas do treino + 336 janelas de replay contínuo, cada conjunto original e com clipping: **906 casos**, correlacionados e parcialmente repetidos, não 906 ensaios independentes.

| Verificação | Resultado |
| --- | --- |
| Maior diferença absoluta entre features | `5,86425e-5`, feature 6 (g/s) |
| Tolerância `atol=1e-4, rtol=1e-5` | Passou nas 19 features |
| Diferença de probabilidade por usar features C++ em vez de Python no mesmo C++ | 0 nos casos testados |
| C++ vs média das primeiras 60 árvores sklearn | Máximo `1,09408e-7` |
| Decisões divergentes a 0,8, C++ vs 60 árvores | **0/906** |
| 300 árvores vs primeiras 60 | Máximo `0,0583333` de probabilidade; **2/906** decisões diferentes |
| Reexportação com o exportador original | Header idêntico após normalizar finais de linha |

As duas divergências 300↔60 correspondem a casos de janelas do treino original/com clipping; não indicam erro do percurso em C++. Demonstram que o artefacto reduzido não é o mesmo classificador de 300 árvores. No dataset de treino, a 0,8, o modelo de 300 árvores reconhece 59/60 janelas positivas e o exportado 60/60; estes números são **ressubstituição**, não validação independente.

Paridade no host e compilação de objeto Xtensa não substituem a execução de vetores de referência na placa, particularmente junto de thresholds. A validade do contrato exige rejeitar NaN/Inf, tamanho incorreto e janelas com lacunas; os headers recebidos não fazem essa validação.

## 6. Dataset, leakage e simulação ±3g

### Intervalos de cada CSV

Todos os números estão em g. `>±3g` conta amostras com pelo menos um eixo fora de `[-3,3]`; uma amostra pode ultrapassar o limite em vários eixos.

| Ficheiro | N | X mín…máx | Y mín…máx | Z mín…máx | Magnitude mín…máx | >±3g |
| --- | ---: | --- | --- | --- | --- | ---: |
| fall__ana__20261202_163200.csv | 501 | -0,5614…1,0159 | -1,6280…0,8258 | -3,1030…0,3864 | 0,1034…3,5197 | 1 |
| fall__ana__20261202_163222.csv | 501 | -0,4295…4,1879 | -0,5492…2,7508 | -4,5697…0,5833 | 0,1848…6,7814 | 1 |
| fall__ana__20261202_163236.csv | 501 | -1,1045…3,6765 | -1,1402…4,5758 | -1,7318…0,7909 | 0,1148…5,3698 | 3 |
| fall__ana__20261202_163247.csv | 500 | -0,6174…2,1674 | -1,2591…3,7242 | -3,4356…0,9508 | 0,0475…3,8119 | 2 |
| fall__ana__20261202_163300.csv | 501 | -3,2424…2,8856 | -2,8439…3,6000 | -4,1742…0,2227 | 0,1983…4,8584 | 3 |
| fall__ana__20261202_163311.csv | 501 | -1,5129…2,3788 | -1,4697…1,6568 | -3,7265…1,6598 | 0,2677…4,3699 | 1 |
| fall__ana__20261202_163322.csv | 501 | -2,0780…4,0121 | -2,2947…4,1098 | -3,6689…1,4970 | 0,2427…6,5331 | 5 |
| fall__ana__20261202_163335.csv | 501 | -2,4492…3,5515 | -1,7765…4,4765 | -4,0689…2,1795 | 0,2322…6,2916 | 4 |
| fall__ana__20261202_163346.csv | 500 | -2,0061…2,6750 | -2,3712…4,2136 | -4,3962…0,2848 | 0,1679…6,1332 | 1 |
| fall__ana__20261202_163357.csv | 501 | -1,3591…3,4780 | -2,0955…3,4962 | -1,8750…0,3348 | 0,2618…5,1448 | 2 |
| walk__ana__20261202_163537.csv | 2001 | -1,3629…1,5242 | -0,1742…1,4212 | -0,6326…0,5500 | 0,2456…1,7548 | 0 |
| walk__ana__20261202_163606.csv | 2001 | -1,2780…0,0629 | -0,0712…1,5144 | -0,6333…0,6538 | 0,2640…1,6146 | 0 |
| walk__ana__20261202_163636.csv | 2001 | -1,0841…0,4250 | -0,4061…1,6152 | -0,4947…1,2773 | 0,5508…1,8445 | 0 |

Resultado agregado: **10/10 gravações de queda (100%)** excedem ±3g por eixo; **23/5008 amostras (0,4593%)**. Há 40 amostras de queda com magnitude >3g, mas isso não significa saturação por eixo. Nas marchas, 0/6003 amostras excedem ±3g.

Os extremos globais das quedas são X `[-3,2424;4,1879]`, Y `[-2,8439;4,5758]`, Z `[-4,5697;2,1795]`; magnitude `[0,0475;6,7814]`. Não se deve limitar a magnitude a 3g: após limitar cada eixo, o máximo possível é `3*sqrt(3)=5,19615g`.

### Leakage e limitações das etiquetas

`load_dataset()` agrupa por **pessoa**, não por ficheiro. Com várias pessoas, `LeaveOneGroupOut` mantém pessoas separadas. Porém, só existe `ana`, pelo que o código executa `StratifiedKFold(5, shuffle=True, random_state=0)` sobre janelas.

Reprodução do split original: **117/117 janelas de teste têm a sua gravação também em treino; 112/117 (95,73%) partilham amostras físicas com alguma janela de treino**. Existe leakage demonstrado, não apenas uma hipótese. Os novos splits por ficheiro desta auditoria têm zero gravações e zero amostras partilhadas entre treino e teste. `GroupKFold` mantém grupos disjuntos; continua a ser necessário um teste por pessoa quando existirem vários participantes.

O loader produz 60 janelas positivas e 57 negativas. Só aceita janelas de `fall` com pico ≥2g e descarta as restantes dessa gravação. Essa seleção guiada pela classe cria uma avaliação condicionada ao impacto: não mede o desempenho durante toda a vida normal do utilizador. As únicas atividades negativas são marchas. Não há sentar, deitar, correr, saltar, agachar, escadas, tropeçar sem cair, impactos de ferramentas, manipulação ou queda do dispositivo sem pessoa.

**O pré-filtro de 2g, sozinho, já acerta nas 117 janelas selecionadas.** A marcha inteira tem magnitude máxima de 1,84451g. Por isso, a ausência de falsos positivos não demonstra capacidade de distinguir uma queda de um movimento vigoroso sem queda. Dividir por gravação corrige o leakage, mas não esta limitação do dataset.

### Experiência de clipping e validação correta

Aplicou-se `np.clip(amostras, -3, 3)` **a cada eixo antes das features**. Usaram-se exatamente os mesmos IDs de janelas/splits nas comparações; nenhum pré-filtro de uma janela positiva muda de elegibilidade com este clipping. **59/60 janelas positivas (98,33%)** mudam, apesar da pequena percentagem de amostras afetadas.

Foram testados três cenários: treinar original/testar original; treinar original/testar clipping; e **retreinar em clipping dentro de cada fold/testar clipping**. Nunca se usaram dados do ficheiro de teste para treinar o modelo desse fold. As 60 árvores são sempre as primeiras 60 do modelo treinado no respetivo fold. Os parâmetros e o limiar não foram afinados nos resultados destes testes.

Tabela com limiar operacional **0,8** e pré-filtro de 2g. `TP/FN` conta janelas de queda; todas as linhas têm **TN=57, FP=0**. Os resultados sem pré-filtro são iguais nestas janelas e constam do JSON.

| Treino → teste | Árvores | GroupKFold por ficheiro, 5 folds: TP/FN | Recall | Leave-one-recording-out, 13 folds: TP/FN | Recall |
| --- | ---: | --- | ---: | --- | ---: |
| Original → original | 300 | 58/2 | 96,67% | 58/2 | 96,67% |
| Original → clipping | 300 | 57/3 | 95,00% | 57/3 | 95,00% |
| Clipping → clipping | 300 | 58/2 | 96,67% | 58/2 | 96,67% |
| Original → original | 60 | 57/3 | 95,00% | 57/3 | 95,00% |
| Original → clipping | 60 | 56/4 | 93,33% | 56/4 | 93,33% |
| Clipping → clipping | 60 | 56/4 | 93,33% | 57/3 | 95,00% |

Com o limiar de decisão do treino, **0,5** (empates para classe 0), todos estes cenários por gravação têm TP=60, TN=57, FP=FN=0. O relatório original imprime `predict()` nesse limiar; **não valida o limiar 0,8 do demonstrador**. A validação aleatória original dá 100% a 0,5 para 300 árvores, mas a 0,8 já perde duas janelas.

O replay contínuo leave-one-recording-out, com 336 janelas por cenário, fase do Arduino e pré-filtro, assinala pelo menos uma janela em **10/10 gravações de queda**, nos três cenários, tanto com 300 como com 60 árvores. Nas três marchas não há alertas; assumindo 100 Hz, isso representa só **60,03 segundos** de atividade negativa. Não há timestamps verdadeiros dos eventos para medir latência; reconhecer uma gravação não comprova instante correto de deteção.

**Conclusão da simulação:** o clipping preserva uma separação forte neste conjunto, com uma pequena perda por janela no modelo exportado. Não justifica uma declaração de eficácia do ADXL335 real. O componente tem alcance garantido mínimo ±3g e típico ±3,6g; clipping ideal não reproduz offset, sensibilidade, filtragem, ruído, largura de banda, ADC ou recuperação de saturação. Valores calculados acima de ±3g também não provam que o sensor original era um ADXL345.

## 7. Compatibilidade com o firmware atual

Confirmado em `firmware/wearable/src/headers/config.h`, `src/cpp/accelerometer.cpp`, `ecg.cpp`, `events.cpp`, `lorawan.cpp`, `gps.cpp`, `display.cpp`, `diagnostics.cpp` e `wearable.ino`:

| Recurso | Configuração atual | Implicação |
| --- | --- | --- |
| ADXL335 X | GPIO4, ADC2_CH0 | Não é SDA do OLED nesta configuração; não introduzir Wi-Fi sem rever ADC2 |
| ADXL335 Y/Z | GPIO34/ADC1_CH6; GPIO39/ADC1_CH3 | Mantêm-se no adaptador de aquisição |
| ECG | GPIO36/ADC1_CH0 | **Conflita com `PIN_X=36` do demonstrador `_a`** |
| ADC | Resolução 12 bits; atenuação por pino `ADC_11db` | Não copiar a alteração global de atenuação do demonstrador |
| Conversão para g | `(mV-1650)/330`, comum aos três eixos | Apenas nominal; calibrar por eixo na montagem final |
| ADXL | 100 Hz alvo, `vTaskDelayUntil(10 ms)`, core 0, prioridade 4, stack 4096 B | Adquirir uma vez; não criar segundo leitor ADC |
| ECG | 200 Hz alvo, esp_timer + notificação, core 1, prioridade 5, stack 6144 B | Preservar integralmente; medir lacunas/timeouts com ML |
| LoRaWAN/SX1276 | Core 0, prioridade 2, stack 8192 B; SPI 5/19/27/18, RESET14, DIO0=26, DIO1=33 | Inferência não deve atrasar RX1/RX2 ou o callback cooperativo |
| GPS NEO-M8N | Core 1, prioridade 2, stack 4096 B; UART2 RX17/TX16, 9600 baud | Sem conflito de pinos; preservar drenagem do buffer UART |
| OLED | Core 1, prioridade 1, stack 6144 B; I²C 21/22; render mínimo 50 ms | Um só proprietário de I²C; não instanciar outro display |
| Gestor de segurança | loop, prioridade 3, pausa 10 ms | Continua proprietário de suspeita, cancelamento e emergência |
| Diagnóstico | Core 0, prioridade 1, stack 4096 B | Acrescentar métricas agregadas; evitar Serial por amostra |

O código confirma a pinagem programada; não se verificou fisicamente a cablagem ou a tensão do breakout. `hardware/wiring.md` documenta a mesma pinagem. O wearable não inicia Wi-Fi.

O ADXL atual faz três leituras sequenciais, uma por eixo, sob `mutexAdcSensores`, com espera máxima de 3 ms; o ECG usa o mesmo mutex e espera 2 ms. Os demonstradores fazem quatro leituras por eixo, **12 leituras por amostra**. Copiar esse oversampling aumenta a ocupação ADC e altera ruído/banda face ao treino e à aquisição atual; deve ser uma decisão medida e igualada na recolha/produção.

O teste inicial ADXL verifica estabilidade de 50 amostras e magnitude média de 0,5…1,5g. Não estima offsets ou sensibilidades. Uma lacuna superior a 30 ms reinicia a heurística atual; timeouts ADC são contabilizados. Para ML, cada amostra perdida deve invalidar ou marcar explicitamente a janela, mesmo quando o intervalo não excede 30 ms. Uma janela com 200 valores não garante dois segundos de observação.

A heurística existente exige baixa gravidade <0,5g durante pelo menos 80 ms, impacto ≥2,3g na janela de impacto de 500 ms e imobilidade durante 3 s, com limite de fase de 10 s e espera após queda de 10 s. Deve continuar disponível como fallback. O ECG utiliza `emMovimento` e a frescura do ADXL para estabelecer a referência cardíaca; essa interface não pode desaparecer ao substituir a decisão de queda.

Ao ativar/restaurar uma emergência, `events.cpp` pausa o ADXL e solicita Classe C; ECG/GPS continuam. Após `RESET_NORMAL`, retoma o ADXL e solicita Classe A. A integração deve limpar janelas, decisões pendentes e cooldowns na pausa/retoma, sem alterar a persistência e o protocolo de reset.

### Temporização, CPU, stack e energia

- Não executar features/inferência no callback de esp_timer, numa ISR, sob mutex ADC/estado ou numa secção crítica prolongada.
- Evitar ML na tarefa ADXL de prioridade 4/core 0: um cálculo demorado aí pode preterir o rádio de prioridade 2. O demonstrador autónomo ainda faz OLED/Serial síncronos no caminho de aquisição.
- O `loop()` entregue espera por `micros()` regressando continuamente; não bloqueia entre períodos. Após atrasos, `nextTick += PERIOD_US` pode gerar leituras de recuperação em rajada, sem recuperar amostras físicas perdidas. Não transportar esse scheduler para FreeRTOS.
- Não pôr `ring` e `win` na stack de 4096 B: só esses arrays somam 4800 B. Usar memória estática com propriedade definida. O modelo não precisa de heap por inferência.
- O cálculo é pequeno em princípio, mas não foi medido tempo de execução no ESP32. Medir WCET, percentis, preempção e margem de stack na placa; compilação não demonstra cumprimento temporal.
- O ADXL já está ativo a 100 Hz em modo normal; o custo adicional é processamento, cópias e eventual alteração da aquisição. Não foi medida corrente nem se estima autonomia. Manter a pausa ADXL em emergência e bloquear a tarefa ML sem dados. Não acrescentar light/deep sleep nesta fase: ECG contínuo, UART e janelas LoRaWAN exigem estudo separado.

## 8. Alterações propostas para a implementação posterior

### Treino e exportação

1. Consolidar uma única fonte de treino/features/modelo, com caminhos baseados no script e versões das dependências fixadas; renomear o coletor para ADXL335. Conservar estes resultados como referência.
2. Separar grupos por gravação/sessão antes de gerar janelas; testar também por pessoa. Todas as janelas e augmentations de uma sessão ficam no mesmo fold. Ajustar limiar/hiperparâmetros em validação interna; reservar sessões/pessoas finais sem contacto com afinação.
3. Recolher e anotar quedas e atividades sem queda com impacto, na posição/fixação final. Registar pessoas, sessões, hardware, calibração e condições. Não inferir etiquetas de impacto apenas a partir de `max(m)>=2`.
4. Igualar taxa real, filtragem, oversampling, unidades e calibração entre recolha e produção. Se se mantiver clipping como transformação, aplicá-lo por eixo em treino, validação e C++; medir a variante sem clipping em dados reais calibrados.
5. Avaliar o pipeline contínuo completo: pré-filtro, limiar 0,8 ou outro escolhido em validação, warm-up, persistência de decisões, cooldown, deteção por evento, latência e falsos alarmes/hora de atividade representativa.
6. Validar o número de árvores efetivamente exportado. Aumentar para 300 custa cerca de 16,4 KiB de tabelas neste modelo; não há evidência nesta auditoria de que seja necessário truncar por Flash. Selecionar pelo compromisso medido entre validação e recursos.
7. Acrescentar metadados de exportação: versão, hash do dataset, lista/ordem de features, FS/WIN/STEP, unidades, política de clipping, número de árvores, limiar e calibração esperada. Rejeitar `--max-trees<=0`; os scripts atuais não protegem esse caso. Gerar vetores de referência e verificar Python → header → placa, incluindo margens dos thresholds.

Reexportar o `.joblib` atual **não** faz retreino com clipping: apenas volta a serializar árvores. A opção (a) é aceitável como experiência provisória em bancada/modo sombra, depois de corrigir aquisição e contrato, sem apresentar o resultado como validação do wearable final.

### Ficheiros do wearable a alterar, numa fase futura

| Ficheiro / módulo | Mudança proposta |
| --- | --- |
| `src/headers/config.h` | Modo de deteção, fallback, arrays de calibração, contrato temporal e recursos ML |
| `src/cpp/accelerometer.cpp` | Manter único leitor ADC e `emMovimento`; encaminhar amostras com sequência/tempo sem bloquear; conservar heurística |
| Novos `fall_classifier.h/.cpp` | Buffer, qualidade da janela, inferência e resultado; sem dependências de OLED/rede |
| Novos headers gerados sob `src/headers/` ou subdiretório próprio | Features/modelo canónicos e metadados; namespacing das macros genéricas `FS`/`WIN` |
| `src/cpp/events.cpp` | Seleção da origem de deteção e integração da pausa/reset; continuar proprietário dos estados |
| `src/cpp/diagnostics.cpp` | Contadores de ML, filas, janelas inválidas, tempos, stack e fallback |
| `src/headers/types.h`, se necessário | Estrutura de amostra/resultado independente de `Evento` e identificação da geração |
| `tests/` | Vetores Python/C++, falhas ADC, perdas, janela parcial, pausa/reset, duplicados e modos de seleção |
| README e diagrama de escalonamento | Atualizar depois de confirmar a implementação |

Preservar FPort 3/v1/24 B, tipos 1–5, endianness, IDs e downlink `RESET_NORMAL` em FPort 4. Não é necessário alterar backend, GPS, ECG ou protocolo para transportar uma decisão local de queda pelo caminho já existente.

## 9. Arquitetura proposta e fallback

```mermaid
flowchart TD
  A["Aquisição ADXL335 a 100 Hz"] --> H["Heurística atual e movimento"]
  A --> Q["Fila de amostras com tempo e sequência"]
  Q --> M["Janela válida e classificador"]
  H --> S["Seletor de deteção"]
  M --> S
  S --> E["Gestor de eventos existente"]
```

A aquisição mantém prioridade/core atuais. Propõe-se uma tarefa ML inicialmente em **core 0/prioridade 1**, abaixo do rádio e do ADXL, bloqueada na receção de amostras. É uma escolha inicial a confirmar por medições. Uma fila estática de 32 amostras dá cerca de 320 ms de capacidade nominal a 100 Hz. Envio com timeout zero; fila cheia incrementa contador e invalida a continuidade, sem bloquear aquisição.

A tarefa ML é a única proprietária do `ring` e da janela ordenada. Drena dados e avalia a cada 25 amostras reais após reunir 200 válidas; não executa uma fila de inferências antigas após atrasos. Perdas/intervalos anómalos obrigam a janela nova. Publica resultado numa mailbox com sequência, timestamp, versão/geração, validade e probabilidade; o gestor rejeita resultados antigos ou anteriores ao último reset. Sincronizar pausa/retoma por mudança de geração para impedir que um resultado em curso dispare alarme após reset.

Orçamento inicial: ring+janela 4800 B, fila de 32 amostras com três floats, timestamp uint64 e sequência uint32 em torno de 768 B (confirmar `sizeof`/alinhamento), stack ML 4096 B provisórios, estruturas/mailbox/TCB adicionais. Cerca de 10 KiB adicionais, **estimativa a fechar com mapa e high-water mark**, sem duplicar o framebuffer OLED. Preservar as métricas existentes `ecg_hz`, `acc_hz`, lacunas, timeout ADC, notificações perdidas, heap mínimo e stacks.

| Flag proposta | Comportamento |
| --- | --- |
| `GUARDIAN_FALL_MODE=0` — HEURISTICA | Só a deteção atual pode iniciar suspeita; modo predefinido |
| `GUARDIAN_FALL_MODE=1` — ML_SOMBRA | Calcula e regista ML; a decisão operacional continua a ser a heurística |
| `GUARDIAN_FALL_MODE=2` — ML_ATIVO | ML pode iniciar suspeita se janela e resultado forem válidos |
| `GUARDIAN_FALL_FALLBACK=1` | Em ML_ATIVO, usar heurística se ML não estiver pronto, falhar criação/inicialização, perder continuidade ou devolver resultado inválido/expirado |

Um resultado ML negativo e válido não é uma falha e não ativa automaticamente fallback. A heurística continua a receber amostras em paralelo para estar pronta quando necessária. Uma falha do próprio ADC pode comprometer **ambos** os detetores: fallback de software não recupera medições inexistentes. O seletor deduplica as ocorrências; não usar um OR permanente não documentado entre os dois algoritmos.

O classificador só publica suspeita de queda. O gestor atual conserva janela de cancelamento de 7 s, pressão de 2 s, buzzer, persistência, uplinks e emergência até reset. O alerta visual de 5 s do demonstrador não deve substituir esse ciclo de vida.

## 10. Formato exato para nova recolha

Para compatibilidade imediata com o loader entregue, o formato mínimo é:

```csv
ax,ay,az
0.0123,-0.0182,1.0031
0.0141,-0.0176,1.0018
```

Nome: `<atividade>__<pessoa>__<YYYYMMDD_HHMMSS>.csv`, valores em g, ponto decimal e vírgula separadora, 100 Hz alvo. Só `fall` é positivo no loader atual; todos os outros nomes são negativos. Este formato não documenta perdas ou latência e não é suficiente para a recolha auditável recomendada.

**Formato recomendado para a nova versão do coletor/loader:**

```csv
t_us,seq,ax,ay,az,x_mv,y_mv,z_mv,valid,clip_mask
1000000,0,0.0123,-0.0182,1.0031,1654,1644,1981,1,0
1010000,1,0.0141,-0.0176,1.0018,1655,1644,1981,1,0
```

- `t_us`: instante monotónico uint64 em microssegundos de aquisição, obtido no wearable; registar a convenção usada para as três leituras sequenciais. Não usar tempo de chegada USB como relógio de aquisição.
- `seq`: sequência de slots de aquisição, incrementada também quando falha uma leitura, para tornar perdas observáveis.
- `ax,ay,az`: g calculados com calibração por eixo, incluindo gravidade, **antes do clipping de treino**. Não remover a gravidade nem normalizar cada janela para magnitude 1.
- `x_mv,y_mv,z_mv`: tensões efetivamente lidas em mV; valores de aceleração do exemplo são ilustrativos e dependem da calibração registada.
- `valid`: 1 se a amostra completa é utilizável; 0 se inválida. Em falha usar `nan` nos campos indisponíveis e invalidar a janela; nunca preencher com zero para parecer queda livre.
- `clip_mask`: bits 0/1/2 para X/Y/Z quando o valor calibrado excede ±3g e seria limitado pelo pipeline. Não é uma indicação física infalível de saturação do sensor. Registar separadamente suspeitas de rail/ADC na metadata quando observadas.

O novo loader deve selecionar **explicitamente apenas `ax,ay,az` pelo nome**, validar `valid`/finitude e continuidade e aplicar a transformação escolhida. O `np.loadtxt` atual leria todas estas colunas como eixos: não usar o formato enriquecido sem adaptar o loader.

Guardar um manifesto `manifest.csv`, uma linha por gravação:

```csv
recording_id,file,label,person,session_id,sensor,device_id,mount,fs_hz,zero_x_mv,zero_y_mv,zero_z_mv,sens_x_mv_g,sens_y_mv_g,sens_z_mv_g,oversample,supply_mv,firmware_commit,bandwidth_hz
r001,fall__p01__20261209_100000.csv,fall,p01,s01,ADXL335,w01,cinto,100,1650,1650,1650,330,330,330,1,3300,<COMMIT>,<BANDA_MEDIDA>
```

São valores exemplificativos, não calibração recomendada. Adicionar identificação do breakout, condensadores/filtro analógico, mapeamento e sentido dos eixos, superfície e cenário. Para cada eixo, medir +1g/-1g na montagem: `zero=(Vmais+Vmenos)/2`, `sens=(Vmais-Vmenos)/2`; não zerar os três eixos numa única postura com gravidade aplicada.

Guardar anotações separadas `events.csv`:

```csv
recording_id,event_id,event_type,start_us,impact_us,end_us
r001,e001,fall,2500000,3000000,4200000
```

Definir etiquetas de janelas a partir destas anotações, sem usar o pico previsto pelo próprio algoritmo como verdade. Sessões da mesma gravação contínua permanecem juntas no split, mesmo que divididas em vários CSVs. Recolher vários participantes/sessões e negativos com impacto; manter conjunto final separado. Usar ensaios de queda controlados com proteção e sem expor participantes a quedas perigosas.

## 11. Verificações antes de ativar ML

| Área da auditoria posterior | Verificação concreta |
| --- | --- |
| `esp32-freertos` | Propriedade dos buffers, fila cheia, preempção, ausência de inferência sob locks, stack em bytes, pausa/geração/reset, latência SOS e rádio |
| `esp32-peripherals` | Calibração por eixo, ADC1/ADC2, ruído com SX1276, largura de banda/aliasing, tensões, gaps, preservação do ECG e UART/I²C |
| `esp32-lowpower` | Corrente medida com/sem ML, tarefa bloqueada sem dados, pausa em emergência; não presumir ganhos de autonomia |
| Placa completa | Reproduzir vetores golden e medir tempos de aquisição/inferência durante join, TX, RX1/RX2, Classe C, GPS contínuo e OLED |
| Dados/modelo | Teste final por pessoa/sessão, atividade negativa prolongada, falsos alarmes/hora, recall por evento e latência anotada |

Proposta de critério de engenharia inicial: inferência+features normalmente abaixo de 5 ms e sempre concluída antes do próximo intervalo de avaliação de 250 ms, com medição de pior caso sob carga; nenhum aumento de lacunas/timeouts ECG atribuível ao ML, sem regressão de RX1/RX2 ou SOS, fila sem perdas em operação nominal e margens de stack observadas suficientes. Estes são objetivos propostos, não resultados medidos. A meta de falsos alarmes/recall deve ser acordada antes do teste final, com duração de ensaio compatível.

## 12. Reprodução e evidências

Na raiz do repositório, com Python e g++ disponíveis:

```powershell
$auditEnv = Join-Path ([System.IO.Path]::GetTempPath()) 'guardian-fall-audit-venv'
python -m venv $auditEnv
$auditPython = Join-Path $auditEnv 'Scripts/python.exe'
& $auditPython -m pip install numpy==2.5.5 scipy==1.18.1 scikit-learn==1.9.1 joblib==1.6.0
& $auditPython docs/audits/fall-model-2026-12-08/audit.py `
  --source firmware/FallDetectionModel/FallDetectionModel `
  --compiler '<CAMINHO_G++>' `
  --out '<DIRETORIO_TEMP_RESULTADOS>'
```

O programa nunca grava em `M/` ou no wearable. Dependências usadas: Python 3.12.10, NumPy 2.5.5, SciPy 1.18.1, scikit-learn 1.9.1 e joblib 1.6.0. O modelo foi carregado sem avisos de versão. Guardar o ambiente fora do Git.

Compilação do probe Xtensa, sem carregar código na placa:

```powershell
& '<XTENSA_G++>' -std=c++17 -Os -fno-inline -fstack-usage `
  -ffunction-sections -fdata-sections `
  -Ifirmware/FallDetectionModel/FallDetectionModel `
  -Ifirmware/FallDetectionModel/FallDetectionModel/esp32_fall_detector `
  -c docs/audits/fall-model-2026-12-08/resource_probe.cpp `
  -o '<DIRETORIO_TEMP_RESULTADOS>/resource_esp32.o'
```

Evidências conservadas nesta pasta: [audit.py](audit.py), [native_parity.cpp](native_parity.cpp), [resource_probe.cpp](resource_probe.cpp), [results.json](results.json) e [resource-measurements.txt](resource-measurements.txt). O JSON contém hashes de todos os ficheiros de entrada, parâmetros completos, estatísticas por CSV, métricas a 0,5/0,8 com/sem pré-filtro, comparações por gravação e replay contínuo. Binários e matrizes intermédias ficam no diretório temporário indicado; o script permite recriá-los.

Não se compilou nem carregou o wearable completo nesta auditoria, nem se mediu corrente ou tempo de execução na placa. A compilação Xtensa do probe foi executada pelo terminal remoto; o lançamento do mesmo compilador na sessão restrita falhou por reposicionamento de DLL do Windows. O probe remoto compilou com sucesso; a limitação de execução local não foi interpretada como erro do modelo.

### Fontes

- Código recebido: `M/fall_detector.py`, `export_model.py`, `fall_features.h`, ambos os headers/modelos e os dois sketches, com hashes em `results.json`.
- Firmware: `firmware/wearable/wearable.ino`, `src/headers/config.h`, `types.h`, `accelerometer.h` e implementações dos sensores, eventos, rádio, display e diagnóstico; pinagem documental em `hardware/wiring.md`.
- [ADXL335, ficha técnica Analog Devices, Rev. B](https://www.analog.com/media/en/technical-documentation/data-sheets/ADXL335.pdf): alcance, tolerâncias, sensibilidade ratiométrica e filtragem por condensadores.
- [GroupKFold, documentação oficial scikit-learn](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.GroupKFold.html): separação por grupos.
- [ADC, documentação oficial Espressif](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc/adc_oneshot.html) e [FAQ ADC](https://docs.espressif.com/projects/esp-faq/en/latest/software-framework/peripherals/adc.html): partilha ADC2/Wi-Fi e limitações dos modos ADC.
- [FreeRTOS IDF, documentação oficial Espressif](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/system/freertos_idf.html): prioridades, afinidade e tamanhos de stack em bytes. A documentação estável consultada não substitui confirmar o SDK efetivamente usado no build final.
