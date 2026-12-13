# Integração do modelo de queda em modo sombra — auditoria consolidada

> Registo histórico de 8 de dezembro de 2026. A árvore de ML foi posteriormente consolidada em `firmware/ml/`; os nomes, hashes e métricas do inventário abaixo descrevem os inputs dessa data. Para o estado atual, consultar o [guia ML](../../../firmware/ml/README.md). O utilitário `audit.py` foi adaptado à hierarquia atual e permite indicar dados/modelo/header por CLI; uma nova execução não reproduz automaticamente os inputs históricos.

Data: 8 de dezembro de 2026. Repositório de referência: `main`, commit `85224b527b4a12b618d4c0402a6a973286dd0d73`, mais as alterações de integração descritas aqui. Não foi criado um commit nem carregado firmware numa placa.

## Resultado e âmbito

O wearable integra as 19 features e as 60 árvores canónicas com **`GUARDIAN_FALL_ML_MODE=1` por omissão**. Neste modo, `selecionarQueda()` devolve exatamente a decisão da heurística existente. Scores ML positivos não iniciam suspeitas nem alarmes. Conservam-se os thresholds/estados da heurística, movimento para referência ECG, cancelamento, buzzer, persistência, uplinks e `RESET_NORMAL`.

O modelo recebido permanece um protótipo com dataset limitado. Esta integração permite observar scores e recursos; não valida a eficácia do ML na deteção de quedas reais. A auditoria inicial encontra-se em [RELATORIO.md](../fall-model-2026-12-08/RELATORIO.md).

Foi esclarecida uma incompatibilidade do pedido inicial: não existe outro ADC1 livre confirmado na montagem documentada. **O utilizador confirmou manter X no GPIO4/ADC2**, preservando a cablagem. Não se mudou o ECG para libertar GPIO36, nem se ocuparam DIO1/DIO2 ou o pino de bateria. A condição «todos os eixos em ADC1» foi assim substituída por essa decisão explícita.

## Alterações implementadas

| Ficheiro / área | Implementação |
| --- | --- |
| `src/headers/fall_ml/fall_features.h` e `fall_model.h` | Cópias byte a byte dos headers canónicos; origem/checksums no README desse diretório |
| `fall_classifier_engine.h/.cpp` | Motor de janela pura; 100 Hz, 200 amostras, passo 25, 19 features, 60 árvores; validação temporal/finitude |
| `fall_classifier.h/.cpp` | Tarefa/fila/stack estáticas, diagnóstico, gerações, pausa/reset, seleção e fallback |
| `config.h` | Modos 0/1/2, recursos ML, checks de conflito com ECG e eixos repetidos; calibração por eixo |
| `accelerometer.cpp` | Encaminha a mesma aquisição para ML depois de libertar os mutexes; preserva a heurística |
| `diagnostics.cpp` | Acrescenta uma linha série `ml` à tarefa de diagnóstico existente |
| Testes nativos | Golden independente NumPy/sklearn, continuidade, overflow, fila cheia, pausa/reset intercalado e modos 0/1/2 |
| README/diagrama | Atualizados com tarefa ML, modos, diagnóstico e limitações físicas |

A pasta `firmware/FallDetectionModel/` e todos os 25 ficheiros de entrada com hashes na auditoria anterior permanecem intactos. `ecg.cpp`, `gps.cpp`, `lorawan.cpp`, `display.cpp`, `events.cpp`, encoder e protocolo não foram alterados. Não se adicionam campos aos 24 bytes de FPort 3 nem se altera FPort 4. Binários, objetos, caches e logs de compilação ficam fora do repositório; `.pyc` e `__pycache__` continuam ignorados pelo Git. As fixtures golden são evidências de teste deliberadas, não ficheiros temporários.

## Mapa final de pinos e aquisição

| Componente | GPIO / interface | Condição |
| --- | --- | --- |
| ADXL335 X | **4 / ADC2_CH0** | Mantido por confirmação do utilizador; não iniciar Wi-Fi com esta pinagem |
| ADXL335 Y | **34 / ADC1_CH6** | Entrada analógica |
| ADXL335 Z | **39 / ADC1_CH3** | Entrada analógica |
| ECG SEN0213 | **36 / ADC1_CH0** | Intacto, alvo de 200 Hz |
| SX1276 | SCK5, MISO19, MOSI27, CS18; RESET14, DIO0=26, DIO1=33 | SPI da placa; DIO2/GPIO32 não reutilizado |
| OLED SSD1306 | SDA21 / SCL22 | I²C, 400 kHz, timeout 20 ms |
| GPS NEO-M8N | RX17 / TX16 | UART2, 9600 baud, buffer RX 2048 B |
| Botão / buzzer | 13 / 23 | Comportamento existente |
| Bateria | GPIO35 reservado pela placa | Não reutilizado |

O ADXL continua com resolução de 12 bits, atenuação por pino `ADC_11db` e uma leitura `analogReadMilliVolts()` por eixo a cada 10 ms. Não se copiaram o GPIO36/X, a atenuação global, as quatro leituras por eixo, OLED ou busy-wait dos demonstradores.

ECG e ADXL continuam a partilhar `mutexAdcSensores`: o ADXL espera até 3 ms e o ECG até 2 ms. O timestamp ML é capturado no início das três leituras, já adquirido o mutex. Depois de o libertar, a amostra é convertida em g, processada pela heurística e enviada sem espera para a fila ML. Nenhuma extração de features, inferência, escrita de diagnóstico ou acesso a outro barramento ocorre sob esse mutex.

`analogReadMilliVolts()` aplica a calibração ADC disponível no core/eFuse. **Não foi efetuada uma calibração física do ADXL335.** Os arrays por eixo mantêm os valores anteriores, 1650 mV a zero e 330 mV/g, com `CALIBRACAO_ADXL335_MEDIDA=false` e `calibrated=0` no diagnóstico. Não se inventaram coeficientes medidos. Na bancada, usar seis posições: `zero=(Vmais+Vmenos)/2`, `sens=(Vmais-Vmenos)/2`, para cada eixo.

Mantêm-se ordem física X/Y/Z, gravidade e unidades g, sem clipping ou rotação. A orientação de fixação em relação ao dataset continua por confirmar. A frequência configurada é 100 Hz; a frequência efetiva/jitter dependem da montagem e devem ser medidos.

## Arquitetura e modos

```mermaid
flowchart TD
  A["Aquisição ADXL335"] --> H["Heurística e movimento existentes"]
  A --> Q["Fila estática de 32 amostras"]
  Q --> M["FallML: janela e inferência"]
  M --> D["Diagnóstico série"]
  H --> E["Gestor de eventos"]
```

O diagrama representa o modo sombra. Cada entrada da fila contém X/Y/Z, sequência, timestamp e geração. `xQueueSend(...,0)` não espera por espaço. A tarefa ML bloqueia em `xQueueReceive(...,portMAX_DELAY)` quando não há dados. Ring, janela ordenada e timestamps pertencem apenas a essa tarefa e têm armazenamento estático. A primeira avaliação ocorre com 200 amostras válidas; depois de 25 em 25. Para obter scores observáveis em sombra, executa-se a floresta em todas as janelas válidas; `positivo` exige pico ≥2g e score ≥0,8.

O motor rejeita NaN/Inf, valores impossíveis acima de 16g por eixo, sequências descontínuas e intervalos fora de 5…15 ms. A duração total dos 199 intervalos tem de estar em 1,99 s ±50 ms. Amostras com mais de 30 ms de atraso de processamento não entram na janela. Nenhum dado em falta é substituído por zeros. A tolerância de jitter é uma política inicial conservadora a avaliar com as métricas reais.

Fila cheia/timeout ADC/leitura inválida invalidam o resultado. O worker drena backlog sem executar inferências antigas em rajada. Pausa e retoma incrementam a geração e invalidam a janela/publicação; uma inferência em curso de geração anterior é descartada ao publicar. A tarefa bloqueia sem amostras durante emergência, e a retoma exige uma janela nova.

| `GUARDIAN_FALL_ML_MODE` | Comportamento |
| --- | --- |
| `0` — desativado | Só heurística; sem alocação estática da tarefa/fila/janela ML |
| `1` — sombra, predefinido | Heurística decide todos os alertas; ML só diagnostica |
| `2` — ativo, experimental | Usa ML válido/fresco; fallback para a heurística enquanto indisponível, inválido ou a aquecer |

No modo 2, um negativo ML válido não é uma falha e não ativa fallback. Resultados positivos são consumidos uma vez por sequência, com cooldown de 5 s; pausa/reset limpa esse estado. O modo 2 não é ativado por este trabalho e não substitui a necessidade de novo dataset/validação. Se o próprio sensor/ADC falhar, o fallback de software não recupera medições inexistentes.

A validade do score expira aos 500 ms com relógio monotónico de 64 bits. Não se usam atomics de 64 bits; os campos são protegidos por um `portMUX`. Sob esse lock fazem-se apenas cópias/atualizações de escalares; não há ADC, inferência, filas, Serial ou esperas. A mesma proteção mantém gerações e snapshots coerentes entre cores.

Diagnóstico, a cada 5 s, na tarefa já existente:

```text
ml mode=1 ready=1 active=1 valid=1 calibrated=0 score=0.983333 peak_g=3.520 window=200 eval=<N> positive=<N> dropped=<N> resets=<N> infer_us=<MEDIDO> max_us=<MEDIDO> stack_free_min_bytes=<MEDIDO>
```

Exemplo de formato, não medição física. `valid=0` significa que o último score conservado não é utilizável. `infer_us/max_us` medem tempo decorrido incluindo preempções, não apenas CPU. As linhas originais `diag`, `mem` e `gps` mantêm os seus campos e semântica.

## Compilação e Flash/RAM antes/depois

| Recurso | Antes | Depois, sombra | Diferença |
| --- | ---: | ---: | ---: |
| Flash | 421 914 B | 434 446 B | +12 532 B |
| RAM global/estática | 29 668 B | 40 708 B | +11 040 B |


Build de referência capturado antes de adicionar os módulos ML; verificado que não continha flag nem fontes ML. Ambos os builds usam `esp32:esp32:esp32`, Arduino-ESP32 3.3.12, ESP-IDF 5.5.5, GCC Xtensa 14.2.0, partição predefinida de 1310720 B para aplicação, 327680 B de RAM e o perfil predefinido `GUARDIAN_DEMONSTRACAO=1`. O final foi compilado com `--clean`, quatro jobs e `-fstack-usage`, que só produz informação de análise. Não houve upload.

No ELF final, `FALL_NODES` ocupa **3144 B** e `TREE_OFFSET` **240 B**, uma única cópia, ambos em **`.flash.rodata`** (Flash mapeada/DROM). O `nm` do ELF chama-lhes `d`; confirmou-se a secção com `objdump` para não confundir esse símbolo com DRAM.

Armazenamento ML identificado: objeto `Janela` **5620 B** (ring+janela 4800 B, timestamps 800 B e controlo), fila de entradas **768 B**, stack **4096 B**, TCB **352 B** e controlo de fila **92 B**, além de snapshots/ponteiros/sincronização e alinhamento. O objeto `Janela` está em dados inicializados por conter a flag da primeira avaliação; esse armazenamento também contribui para a imagem Flash.

O `.su` final indica frames de **128 B** na tarefa, **128 B** em `Janela::avaliar`, **32 B** no wrapper e **912 B** em `computeFeatures`: soma de **1200 B** no caminho listado, excluindo internamente libm, RTOS e contexto. `fallPredict` tem frame de **32 B** e itera as 60 árvores sem recursão; não reserva 60 frames. A stack configurada é 4096 B, mas a margem livre efetiva só será conhecida pelo high-water mark na placa.

A RAM reportada pelo Arduino CLI é memória global/estática, não pico de heap nem stack livre durante operação. A stack ML estática de 4096 B já entra no incremento global, ao contrário das stacks existentes criadas dinamicamente. Mantêm-se alocações e gestão de recursos preexistentes no firmware/SDK; a alegação de zero alocações dinâmicas aplica-se ao novo caminho ML (tarefa, fila, janela, inferência e sincronização).

## Auditoria `esp32-freertos`

Foram lidas a skill instalada e a referência de SMP, depois confrontadas com fontes, headers do SDK, build e suites. SDK confirmado: dois cores, tick 1 ms, prioridades 0…24, preempção e time slicing ligados, alocação estática suportada. `StackType_t` é `uint8_t` no port Xtensa e a API estática recebe o tamanho em bytes. A stack ML tem alinhamento explícito `portBYTE_ALIGNMENT=16`.

| Tarefa | Core | Prioridade | Stack configurada | Ativação |
| --- | ---: | ---: | ---: | --- |
| Serviço `esp_timer` | 0 | 22, SDK | 8192 B, SDK | Callback curto de notificação ECG |
| ECG | 1 | 5 | 6144 B | 5 ms, notificação |
| ADXL335 | 0 | 4 | 4096 B | 10 ms; bloqueada na emergência |
| Gestor/loop | 1, SDK | 3 | 8192 B, SDK | Ciclo com pausa 10 ms |
| LoRaWAN | 0 | 2 | 8192 B | Eventos/retry/join/airtime; Classe C 20 ms |
| GPS | 1 | 2 | 4096 B | Leitura bloqueante UART |
| FallML | 0 | 1 | **4096 B estáticos** | Fila de amostras; inferência cada 25 válidas |
| OLED | 1 | 1 | 6144 B | Mailbox, render mínimo 50 ms |
| Diagnóstico | 0 | 1 | 4096 B | Mailbox a cada 5 s |

Não existe tarefa ML na prioridade ADC/ECG ou acima do rádio. Não se introduziram locks que atravessem I/O, alocações por amostra, espera ativa, `vTaskSuspendAll`, ISR de classificação ou chamadas de inferência no timer. A fila é limitada; em sobrecarga perde-se a janela ML e conserva-se o caminho da heurística.

O watchdog existente continua configurado para 30 s, com os IDLEs dos dois cores e panic; a integração não o desliga nem o alimenta artificialmente para esconder uma tarefa ocupada. O modelo tem 60 árvores pequenas sem recursão e loops de features limitados a 200 amostras. Ainda é necessário medir execução/stack sob carga e confirmar que os IDLEs e as janelas do rádio progridem.

## Auditoria `esp32-peripherals`

Foram lidas a skill e as referências ADC/barramentos. O core usado é Arduino-ESP32 sobre IDF 5.5.5; não se aplicaram migrações de drivers IDF 6.x a este projeto. A pinagem efetiva provém de `config.h`, documentação da placa e confirmação do utilizador, não de uma pinagem genérica inventada.

- **ADC1/ADC2:** uma única aquisição ADXL; mesmo mutex partilhado com ECG. Sem DMA concorrente no ADC1, sem outro leitor em ML, sem Wi-Fi introduzido. Continua por medir a duração real das três leituras e a eventual espera ECG de 2 ms.
- **SPI/SX1276:** nenhum novo utilizador ou acesso SPI. ML é preemptível por rádio. O callback cooperativo/IRQ e RX1/RX2 permanecem intactos; ausência de regressão temporal exige bancada.
- **I²C/OLED:** único proprietário na tarefa OLED. Não se instancia um segundo display. Timeout e recuperação existentes mantidos.
- **UART/GPS:** a tarefa ML não faz parsing NMEA nem usa a UART; buffer e prioridade GPS mantidos. Verificar contadores/frescura durante join/TX/RX e inferência.
- **Alimentação/medição:** não se alteram atenuação, alimentação ou calibração física por suposição. Medir rail, ruído, banda analógica/aliasing e extremos ADC com rádio ativo. O domínio ADC não deve ser confundido com o alcance ±3g garantido do sensor.

## Auditoria `esp32-lowpower`

Foi aplicada a análise da skill ao ciclo de execução e à configuração real. Não há novo light sleep, deep sleep, tickless idle ou mudança de frequência. O SDK consultado não tem `CONFIG_PM_ENABLE` ou tickless idle ativados. ECG contínuo, UART e receção LoRaWAN não foram sacrificados para poupar energia.

O ML acrescenta até 100 despertares/s para consumir amostras e quatro inferências/s em funcionamento normal. Isso tem um custo que **não foi medido**. Sem dados, o worker bloqueia; durante emergência o ADXL já fica pausado e a fila é drenada antes de bloquear. Scores saem apenas na tarefa de diagnóstico, a cada 5 s; não há Serial a 100 Hz. Não se estimam mA, duração de bateria ou ganhos de autonomia sem medição.

## Achados corrigidos e pendências

| ID | Severidade / área | Correção ou estado |
| --- | --- | --- |
| F01 | Alta — conflito GPIO36/X do demonstrador | Não copiado; ECG36 intacto, X4 confirmado pelo utilizador; checks de pinos distintos no build |
| F02 | Alta — inferência na aquisição/locks ou concorrência ADC adicional | Módulo e tarefa separados, fila sem espera; nenhum ADC no ML |
| F03 | Alta — resultados anteriores a pausa/reset | Geração e invalidação verificadas ao publicar; teste com pausa intercalada antes de publicar |
| F04 | Alta — janela com perda/rajada/tempo incorreto | Sequência, timestamps, idade, intervalo e duração total validados; fila cheia invalida |
| F05 | Alta no modo ativo — score/cooldown reaparecer por rollover de `micros()` | Expiração e cooldown em monotónico de 64 bits; teste após mais de um ciclo de 32 bits |
| F06 | Alta — buffers de 4800 B numa stack de 4096 B | Buffers/timestamps como storage estático, stack separada/alinhada; análise `.su` e HWM instrumentado |
| F07 | Compatibilidade/sincronização — pressupor atomics de 32 bits lock-free em Xtensa | Build detetou a premissa falsa; substituídos por secções críticas curtas, sem libatomic aninhada |
| P01 | Pendência física — calibração/orientação/dataset | Coeficientes nominais identificados; calibração e novo dataset antes de promover ML a ativo |
| P02 | Pendência física — latência/stack/corrente/RF | Instrumentação pronta e checklist abaixo; nenhum resultado físico presumido |

Não ficaram achados críticos ou altos de software identificados por esta revisão por corrigir. Isto não equivale a certificar temporização ou eficácia na placa; P01/P02 são condições de validação física explicitamente pendentes.

## Testes e evidências

Suite nativa completa passou com `-Wall -Wextra -Werror`: integridade/payload/NVS/ACK/reset, sensores, rádio nos dois perfis, OLED, diagnóstico, GPS/TinyGPS++, políticas de rede, sintaxe do sketch e API RadioLib 8.0.0 real. Passaram os novos testes de ML nos modos 0, 1 e 2:

- 19 features e probabilidade comparadas com fixture independente NumPy/sklearn, derivada do dataset auditado;
- janela incompleta, stride, rollover de timestamp/seq, amostra em falta, rajada, NaN e deriva de frequência;
- falha de criação da tarefa, fila cheia e descarte das entradas de geração antiga;
- ML positivo sem alarme em sombra e consumo único/fallback no modo ativo;
- pausa/retoma exige janela nova; resultado em curso não sobrevive à invalidação;
- expiração após mais de 71 minutos sem consulta prévia, evitando falsa frescura por wrap;
- buffer de diagnóstico e campos antigos preservados; diagrama atualizado testado.

Os testes usam duplos de RTOS/periféricos e não demonstram concorrência SMP ou consumo. Os checksums dos headers copiados são iguais aos originais. A paridade de 906 casos da auditoria anterior é preservada pela cópia byte a byte; a suite integrada acrescenta validação do motor temporal/adaptador, sem voltar a treinar ou alterar os nós.

Resultados quantitativos em [BUILD-METRICS.json](BUILD-METRICS.json); proveniência em `firmware/wearable/src/headers/fall_ml/README.md`. As fontes/testes/documentação alterados ficam no repositório; logs/ELFs/objetos permanecem fora dele.

Reprodução na raiz do repositório:

```powershell
& firmware/wearable/tests/run_host_tests.ps1 -Compiler '<G++_NATIVO>'
arduino-cli compile --fqbn esp32:esp32:esp32 --clean --jobs 4 `
  --build-property 'compiler.cpp.extra_flags=-fstack-usage' `
  --build-path '<DIRETORIO_TEMP_BUILD>' firmware/wearable
```

Não alterar credenciais para reproduzir estes comandos. `GUARDIAN_FALL_ML_MODE` pode ser definido em `config.h` ou no conjunto de flags de compilação C++; por omissão é sombra.

## Checklist de bancada

- [ ] Confirmar pinos/cablagem e rail 3V3; manter Wi-Fi desligado com X no ADC2. Fotografar/identificar a revisão da placa e o breakout.
- [ ] Medir +1g/−1g por eixo; introduzir offsets/sensibilidades medidos nos arrays de `config.h` e só então marcar `CALIBRACAO_ADXL335_MEDIDA=true`. Verificar gravidade ~1g nas seis posições.
- [ ] Confirmar posição/fixação e sentido X/Y/Z; registar banda/condensadores, ruído e eventuais saturações, também com rádio a transmitir.
- [ ] Reproduzir vetores golden no ESP32 e comparar score/features com Python.
- [ ] Registar `acc_hz`, `ecg_hz`, lacunas, `ecg_adc_timeout` e notificações perdidas com ML 0 e 1; não aceitar degradação atribuível ao ML. Medir tempo sob mutex ADC e skew dos eixos.
- [ ] Medir `infer_us/max_us` e, com GPIO/trace, CPU efetiva/preempção. Objetivo inicial: normalmente <5 ms, sem ultrapassar o intervalo de 250 ms, sem rajadas ou filas acumuladas.
- [ ] Registar `stack_free_min_bytes` de ML/ECG/ADXL/rádio/loop/OLED/GPS/diagnóstico sob carga; confirmar margem adequada, sem usar o valor do duplo de teste como medição.
- [ ] Ensaiar join, uplinks, SF alto/NbTrans, RX1/RX2/TxDone, mudança A/C, perda/restauro de cobertura e falta de ACK, confirmando ausência de TWDT e regressões RF.
- [ ] Ensaiar SOS durante inferência/OLED/I²C preso, NMEA contínuo e GPS sem fix; verificar resposta do botão/buzzer e frescura GPS.
- [ ] Confirmar pausa em emergência, reset por USB/downlink, reboot com emergência persistida e nova janela após retoma; ML em sombra nunca deve gerar eventos de alarme.
- [ ] Medir corrente na placa completa com firmware ML 0 e 1, mesma alimentação, sensores, rádio e brilho/cadência OLED; incluir períodos estáveis, TX e Classe C, com várias repetições.
- [ ] Fazer soak de 48–72 h, incluindo rollover de `micros()`, stacks, heap, fila e scores; não apagar NVS entre ensaios para esconder falhas.
- [ ] Recolher novo dataset com pessoas/sessões/atividades sem queda representativas e impactos negativos; só promover modo ativo após validação por gravação/pessoa, latência e falsos alarmes/hora.

## Fontes técnicas consultadas

- Skills locais `esp32-freertos` (incluindo SMP), `esp32-lowpower` e `esp32-peripherals` (incluindo ADC/barramentos), confrontadas com o SDK instalado; as referências genéricas IDF 6.x não foram tratadas como versão do projeto.
- [FreeRTOS IDF 5.5.5, documentação oficial](https://docs.espressif.com/projects/esp-idf/en/v5.5.5/esp32/api-reference/system/freertos_idf.html).
- [ADC Arduino-ESP32, documentação oficial](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/adc.html), com verificação da implementação instalada 3.3.12.
- [LILYGO T3 V1.3 SX1276, documentação da placa](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/docs/en/t3_v13_sx1276/t3_v13_sx1276.md), `hardware/wiring.md` e confirmação do utilizador para X no GPIO4.
- `config.h`, fontes reais do wearable, `sdkconfig.h`, `FreeRTOSConfig.h`, `portmacro.h`, headers da API estática, ficheiros `.su` e símbolos do ELF final.
