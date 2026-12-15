# Firmware do LoRa Guardian

O avisador sonoro da montagem final é o **TMB12A05, eletromagnético ativo**, comandado pelo **GPIO23** através de níveis `HIGH`/`LOW`. [Montagem e ligações](../../hardware/wiring.md) · [Ensaio comparativo e seleção final](../tests/teste_buzzer/README.md).

## Modelo de queda V2.1a em modo ativo experimental

Modelo experimental V2.1a; configuração atual `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`. Estes são os valores efetivos das macros em `config.h`; os comentários antigos de sombra/trace nesse cabeçalho não alteram a seleção. O perfil de rádio é separado e mantém `GUARDIAN_DEMONSTRACAO 1` por omissão.
O ML recebe as mesmas amostras ADXL335 usadas pela heurística, calcula 18 features
e executa as 60 árvores treinadas a cada 25 amostras, após reunir 200 amostras válidas
a 100 Hz. Exige pico >=2 g, índice 55–140, score >=0,5 e duas janelas positivas
consecutivas. Leituras fora de 100–3200 mV são rejeitadas antes do ML e da heurística.
No modo ativo, uma decisão ML válida pode iniciar a suspeita; se o ML estiver indisponível, inválido ou expirado, aplica-se o fallback heurístico. No modo sombra opcional, só a heurística inicia alarmes. ECG, cancelamento,
persistência, OLED e contrato LoRaWAN permanecem nos caminhos existentes.

| Flag de compilação | Comportamento |
| --- | --- |
| `GUARDIAN_FALL_ML_MODE=0` | ML desativado; sem tarefa, fila ou buffers ML |
| `GUARDIAN_FALL_ML_MODE=1` | Sombra: score só no diagnóstico série |
| `GUARDIAN_FALL_ML_MODE=2` | Experimental: decisão ML válida; fallback para a heurística se indisponível, inválida ou expirada |

O trace detalhado está desativado (`GUARDIAN_FALL_ML_TRACE 0`). O Monitor Série usa 115200 baud. O modo ativo experimental está selecionado (`GUARDIAN_FALL_ML_MODE 2`), com fallback heurístico; a reorganização de pastas não altera estas definições nem os headers do modelo.

O pipeline e a calibração estão em [firmware/ml](../ml/README.md). A reprodução exige os datasets locais completos, incluindo logs, e as dependências de [requirements.txt](../ml/requirements.txt).

O modo 2 é a configuração ativa experimental e já foi ensaiado fisicamente na placa. A cobertura de utilizadores e cenários permanece limitada; um pico inferior a 2 g não cumpre a guarda ML.

O grupo reportou validação física na placa em modo sombra e modo ativo: repouso estável na mesa com score aproximadamente 0,12–0,15, rejeição de pousagens na mesa, sentar e saltos, e deteção de queda em tempo real. A inferência observada foi aproximadamente 0,6 ms, com `acc_gaps=0` nos excertos reportados. Estes resultados descrevem os cenários funcionais/físicos validados pelo grupo, sem extrapolar uma taxa geral de acerto, cobertura de novos utilizadores ou validação clínica. [Registo consolidado](../../docs/validation.md#validação-física-do-v21a-na-placa).
Nenhum score é acrescentado ao payload de 24 bytes. A linha `ml` do
diagnóstico inclui validade, score, pico, janela, avaliações, positivos, perdas,
reinícios, tempo último/máximo e stack mínima. `infer_us` inclui preempções;
não é uma medida isolada do tempo de CPU. `score` só é utilizável com `valid=1`.

A tarefa `FallML` usa core 0, prioridade 1, stack estática de 4096 B e fila estática
de 32 amostras. Nunca lê ADC nem escreve em SPI/I²C/UART/Serial. Bloqueia sem dados;
perda de continuidade, fila cheia, amostra inválida, pausa ou reset invalidam a
janela. Resultados de uma geração anterior não são publicados. Não há alocações
dinâmicas introduzidas pelo caminho ML.

Pinagem mantida por decisão do grupo: X=GPIO4/ADC2, Y=GPIO34/ADC1, Z=GPIO39/ADC1;
ECG=GPIO36/ADC1. Não ativar Wi-Fi sem rever ADC2. O mutex ADC existente continua a
serializar as três leituras ADXL e a leitura ECG; inferência e envio para a fila
ocorrem depois de libertar o mutex. Os coeficientes X/Y/Z em `config.h` foram
medidos em seis posições para o sensor e alimentação do ensaio; `calibrated=1`.
Confirmar a montagem, sensor e alimentação antes de os usar noutra placa.
`analogReadMilliVolts()` calibra a conversão ADC, não substitui essa calibração do
sensor. Não se alteram orientação X/Y/Z, gravidade, oversampling ou clipping.

Ver [proveniência dos headers](src/headers/fall_ml/README.md),
[auditoria consolidada](../../docs/audits/fall-ml-shadow-2026-12-08/RELATORIO.md)
e [auditoria inicial do modelo](../../docs/audits/fall-model-2026-12-08/RELATORIO.md).

Estado: Fases 1 e 2 implementadas em 6 de dezembro de 2026. A validacao nativa nao substitui os ensaios na placa. O contrato permanece FPort 3, v1, 24 bytes, tipos 1-5, big-endian; downlink ASCII `RESET_NORMAL` (12 bytes) em FPort 4. Backend e formatter TTN nao foram alterados nesta fase.

## Compilar e selecionar o perfil

Abrir `wearable.ino`, selecionar ESP32 Dev Module e instalar Arduino-ESP32, RadioLib **8.0.0**, TinyGPSPlus, Adafruit GFX e SSD1306. A configuracao local inspecionada usa Arduino-ESP32 3.3.12 / ESP-IDF 5.5.5, dois nucleos e tick de 1 ms. As pilhas FreeRTOS abaixo sao em **bytes**. Copiar `src/headers/credentials.example.h` para `src/headers/credentials.h` e preencher apenas localmente; nao publicar chaves nem apagar a NVS.

| Perfil em config.h | Heartbeat solicitado | Orcamento aplicado |
| --- | ---: | --- |
| `GUARDIAN_DEMONSTRACAO=1` (omissao) | 60000 ms / 1 min | EU868 1%, 36000 ms de airtime/h |
| `GUARDIAN_DEMONSTRACAO=0` | 300000 ms / 5 min | EU868 + 1250 ms/h, equivalente a 30 s/dia; ate 10 pedidos de ACK por janela de 24 h |

A flag pode ser definida em `config.h` ou como `-DGUARDIAN_DEMONSTRACAO=0` na compilacao. **O periodo nao garante a hora de transmissao.** A SF elevado, o radio adia o heartbeat e qualquer retry ate haver airtime. Um heartbeat de 5 minutos, sozinho, nao assegura a Fair Use Policy. O perfil de 1 minuto destina-se a demonstracoes controladas; nao dispensa a FUP da TTN publica. A quota de ACK e conservadora (conta pedidos, mesmo que o ACK nao chegue); outros downlinks da rede/operador tambem contam para o limite de 10 e devem ser monitorizados na TTN. Consultar a [politica oficial de duty cycle/FUP](https://www.thethingsnetwork.org/docs/lorawan/duty-cycle/).

## Escalonamento final

O [diagrama HTML](diagrams/escalonamento_wearable.html) apresenta as mesmas tarefas e regras.

| Tarefa | Core | Prioridade | Stack | Ativacao e propriedade |
| --- | ---: | ---: | ---: | --- |
| ECG | 1 | 5 | 6144 B | esp_timer de 5000 us; notificacao, ADC e processamento 200 Hz |
| ADXL335 | 0 | 4 | 4096 B | vTaskDelayUntil de 10 ms; bloqueia em notificacao durante emergencia |
| Arduino loopTask / seguranca | 1 pelo SDK local | **3**, definida no setup | 8192 B pelo SDK local | Botao, estados, NVS da aplicacao; pausa 10 ms; publica snapshots, sem I2C nem diagnostico periodico sincrono |
| GPS | 1 | 2 | 4096 B | Bloqueia em uart_read_bytes via HardwareSerial.readBytes; parsing dos bytes; publica por frase/lote |
| LoRaWAN | 0 | 2 | 8192 B | Notificacao por evento/mudanca de classe; timeout por retry/join/airtime; Classe C verifica rececao a cada 20 ms |
| OLED | 1 | 1 | 6144 B | Snapshot mais recente, periodo minimo 50 ms; unico proprietario I2C/framebuffer |
| Diagnostico | 0 | 1 | 4096 B | Mailbox publicada a cada 5 s; formatacao e Serial fora da seguranca |
| FallML (modo 1/2) | 0 | 1 | 4096 B, estatica | Fila estatica 32; janela 200, passo 25; bloqueia sem amostras; invalida na pausa/reset |
| esp_timer (servico SDK) | 0 no SDK local | 22 no SDK local | 8192 B no SDK local | Callback curto envia notificacao ao ECG; nao e ISR de aplicacao |

A afinidade/stack do loopTask e do esp_timer depende das opcoes Arduino/SDK; confirmar na compilacao efetiva. Nao foram introduzidos light sleep, deep sleep, tickless idle, DFS nem alteracoes de frequencia CPU. O TWDT continua configurado para 30 s com monitorizacao dos IDLEs dos dois nucleos. Isso nao certifica prazos: medir RX1/RX2, jitter, margens de pilha e latencia fisica.

### Filas e sincronizacao

- O loopTask e o unico proprietario de modo, causa, IDs, retries locais, NVS de emergencia e buzzer. O radio publica pedidos de reset (mailbox estatica de 1 ID) e ACKs (fila estatica de 16) para o proprietario.
- Filas LoRaWAN separadas: 8 emergencias, 8 confirmacoes tipo 5, 8 cancelamentos, 1 heartbeat substituivel. Ha um pendente independente por classe. Prioridade: **SOS/alarme > reset_normal > cancelamento > heartbeat**. Um retry inferior nunca esconde um SOS; a precedencia da emergencia permanece enquanto aguarda retry/airtime. Uma transacao RadioLib ja iniciada nao e interrompida.
- OLED usa mailbox estatica de **1 snapshot substituivel**. Copia por FreeRTOS; nenhum lock de snapshot abrange desenho, I2C ou Serial. Inicializacao e falhas do OLED tambem ocorrem na tarefa OLED. Transferencias a 400 kHz, timeout I2C de 20 ms por transacao; aborta na primeira falha detetada e tenta recuperar apos 5 s. Falha persistente deixa o controlo de seguranca ativo.
- Diagnostico usa mailbox estatica de 1 snapshot de contadores do proprietario. Sensor/ADC continuam protegidos por mutexes curtos; flags entre nucleos usam atomics.

## Botao, ECG, quedas e estados

SOS exige **3 cliques completos** (premir e soltar), com intervalo maximo de **700 ms entre libertacoes**, nao uma janela total fixa de 700 ms. Debounce de 35 ms. SOS funciona durante arranque e com falha ADC.

ECG continua sempre ativo quando os recursos ADC estao disponiveis: 200 Hz, filtros, BPM, referencia, detecao e apresentacao no OLED. O arranque ECG tem latch de 10 s, que nao reabre no rollover. Por janela de cerca de 1 s exige >=150 amostras, <=2 saturadas fora de 20..4000 e amplitude de 30..2000; exige mais 2 s de sinal estavel. Intervalos de picos aceites: 333..1500 ms. Em repouso com amostra ADXL de ate 100 ms, desvio >=35 BPM da referencia ou dispersao relativa RR >=25% deve persistir por >=15 s; ha cooldown ECG de 60 s. Sao heuristicas experimentais, sem valor diagnostico. BPM medio e referencia so entram como validos no payload se ambos estiverem em 1..250 e o sinal/BPM forem validos; referencia zero nunca invalida um SOS.

Queda: <0,5 g por >=80 ms, impacto >=2,3 g em janela de 500 ms e 3 s de imobilidade. A fase de imobilidade tem prazo global de 10 s apos impacto, que nao reinicia com movimento. Calibrar alimentacao, seis orientacoes e limiares; nao e uma detecao fisicamente certificada.

Indicacoes automaticas recebidas durante arranque ficam retidas ate modo Normal. Uma suspeita abre 7 s para **iniciar** pressao de cancelamento de 2 s, que pode terminar depois desses 7 s. Sem cancelamento, ativa emergencia. Buzzer de suspeita: 500 ms ligado / 1000 ms desligado. Emergencia: SOS Morse uma vez, depois 1000 ms ligado / 5000 ms desligado, silencia ao fim de 30 s; o incidente continua ativo. GPIO do buzzer so e escrito quando muda de nivel.

Na emergencia o ADXL deixa de amostrar e a tarefa bloqueia ate notificacao de retoma; ECG/GPS continuam. Heartbeats periodicos ficam suspensos. O OLED mantem BPM atualizado a 1 s e animacao do coracao limitada pela tarefa de renderizacao, sem ler estados do proprietario diretamente.

## GPS e frescura

UART2 a 9600 baud, buffer RX 2048 bytes verificado antes de iniciar. Sem bytes, a tarefa bloqueia no driver; nao ha polling de 1 ms. Parsing por byte, conversao/publicacao por frase validada ou lote de 128 caracteres para diagnostico. Snapshot tem `snapshotValido` e `atualizadoMs`; getters atualizam apenas a copia e invalidam dados se nao houver publicacao ha mais de 2 s. Posicao exige tambem idade de fix <=10 s. O timestamp do evento e capturado depois do snapshot, evitando underflow; sem fix, o byte 22 e 255. Coordenadas com flag invalida nao sao utilizaveis.

## Rede, airtime e persistencia

- RadioLib usa `setDutyCycle(true, 36000)` e `timeUntilUplink()`. Um gate no SX1276 aplica o orcamento do perfil a **cada TX fisico**, incluindo join e repeticoes internas NbTrans. Se ainda nao puder transmitir, devolve UPLINK_UNAVAILABLE; o evento permanece pendente e o scheduler espera. Nao se reduz o payload nem se contorna o limite para SOS.
- O gate estima airtime a partir do DR/modulacao/comprimento reais preparados pela RadioLib. Reserva `lorawan/airtime_wait` antes de TX. Apos reboot reimpoe todo o ultimo intervalo, conservadoramente, pois millis() anterior nao e recuperavel. Em producao, `ack_count` conserva pedidos de ACK e reboot reinicia conservadoramente a espera de 24 h; isto pode prolongar bastante o adiamento apos reinicios repetidos. Nao apagar NVS para acelerar demonstracoes.
- Callback `setSleepFunction` cede CPU com vTaskDelay. Quando o radio esta em TX/RX, verifica DIO0/DIO1 em passos de um tick e regressa no IRQ; nao espera ate ao timeout completo, o que atrasaria TxDone e RX1/RX2. A margem final de ate 2 ms permanece curta e ativa para precisao. A RadioLib 8 conserva as suas esperas curtas internas. Nao e sleep do ESP32.
- Perda de `isActivated()` ou NETWORK_NOT_JOINED repoe o fluxo OTAA sem apagar eventos. Backoff base 2,4,8,16,32,60 min com jitter +/-10%, limitado a 60 min. Falhas de envio usam 60,120,240,480,960,1800 s; o airtime/quota pode impor espera maior.
- SOS/alarmes e tipo 5 repetem com mesmo tipo/ID ate ACK LoRaWAN. ACK confirma rede, nao tratamento pelo backend. Heartbeat/cancelamento regulares continuam nao confirmados. O backend deduplica por dispositivo/ID/tipo.
- `guardian/delivery_v1` continua blob atomico versionado de 252 bytes da Fase 1: alarme ativo, entregas pendentes e ultima confirmacao. Guarda o alarme ativo e ate 8 entregas criticas anteriores. Em lotacao completa, reset e retido/reavaliado, sem apagar uma emergencia por entregar. ACK so altera NVS atraves do proprietario; falha de gravacao pode causar repeticao deduplicavel.
- Reset grava atomicamente estado normal e confirmacao antes de silenciar/retomar ADXL. Confirma apenas depois de entregar o alarme correspondente. Tipo 5 sobrevive a reboot/perda de uplink e comando repetido em modo normal e idempotente. Pedidos locais ja recebidos incluem o ID observado; o comando remoto ASCII nao tem ID e nao distingue comandos antigos ainda retidos na rede.
- Latch legado `emergency*` e migrado; o blob passa a ser autoritativo. Erro de leitura/formato nao permite sobrescrever estado desconhecido; escrita falhada impede reset mas nao impede SOS em RAM. Sem NVS funcional nao ha garantia de recuperacao apos corte de energia.
- OTAA continua a conservar `persist_v8`/`session_v8`, bloqueando legado/inconsistencia para proteger DevNonce. **Limite existente:** RadioLib 8 transmite JoinRequest antes da callback de persistencia do nonce; a Fase 2 nao resolve essa janela de corte de alimentacao. Nao apagar, clonar nem restaurar NVS antiga; manter Erase All Flash Before Sketch Upload desativado.

Reset USB: Monitor Serie a 115200 baud, enviar `RESET_NORMAL` com CR/LF. Reset USB e local; a confirmacao tipo 5 continua reservada ao downlink de rede.

## Diagnostico e recursos

Linhas `diag`, `mem`, `gps` e, nos modos ML 1/2, `ml`, a cada 5 s, com snprintf em buffer de stack e Serial.println, numa tarefa propria. Frequencias sao medidas, nao metas garantidas. `ecg_adc_timeout` e `ecg_notify_lost` distinguem timeout ADC de notificacoes acumuladas; `ecg_gaps` e `acc_gaps` sao cumulativos. Contadores NMEA desta versao sao cumulativos. GPS inclui idade do snapshot e do fix. `join` indica sessao local; o icone LoRa indica ACK da sonda, nao contacto recente permanente.

`stack_free_min_bytes` mede uxTaskGetStackHighWaterMark para loop, ECG, ADXL, GPS, LoRaWAN, OLED e diagnostico. `heap_min` usa esp_get_minimum_free_heap_size; `heap_largest` mede maior bloco MALLOC_CAP_8BIT. Inclui recusas por classe, substituicoes de heartbeat, descartes locais, resets retidos e erros I2C. Zero de stack indica tarefa nao iniciada. Falhas parciais de criacao limpam tarefas, timers, UART e mutexes; uma falha fatal de radio conserva o handle bloqueado para evitar uso de handle eliminado por produtores/diagnostico.

## Testes e validação física

Na raiz do repositorio:

```powershell
node firmware/wearable/js/test_formatter.js
& firmware/wearable/tests/run_host_tests.ps1 -Compiler g++
```

As suites usam codigo real de eventos, buzzer, encoder, radio, ECG, ADXL, OLED e GPS/TinyGPS++, com FreeRTOS/perifericos/NVS simulados. Cobrem a Fase 1, referencias zero, reset tipo 5, reboot/falhas NVS/ADC, prioridades, perfis, airtime/gate, falta de ACK, perda de sessao, jitter, snapshot/I2C, contadores ECG, limpeza e rollover. O formatter le o schema real do backend, sem o alterar. Requer dependencias Node do backend, g++, TinyGPSPlus e RadioLib 8.0.0 instalados no Arduino. Testes nao provam concorrencia SMP, temporizacao RF ou consumo.

A suite verifica tambem a sintaxe de `lorawan.cpp` contra os headers reais da RadioLib instalada, em ambos os perfis, para detetar assinaturas incompativeis e acessos `protected`. As restantes APIs Arduino/ESP32 continuam simuladas neste teste. O callback cooperativo usa um `Module` explicito e a sua API publica: uma unica leitura de modo por chamada distingue espera temporal (sleep) de espera por DIO (TX/RX, incluindo standby apos TxDone), sem SPI dentro do ciclo de espera.

A compilação ESP32 e os recursos medidos estão registados em [validação atual](../../docs/validation.md#verificação-da-reorganização--13-de-dezembro-de-2026). Passaram 17 variantes nativas, verificações RadioLib e paridade Python/C++; os ensaios físicos V2.1a reportados estão concluídos nos cenários descritos. Os procedimentos seguintes caracterizam robustez e duração além desses cenários, sem atribuir resultados ainda não medidos:

1. SOS por cliques durante OLED normal, I2C lento e SDA/SCL presos; medir GPIO->evento e continuidade do buzzer/ECG.
2. RX1/RX2, TxDone e Classe C/A com o callback cooperativo; medir margem de um tick e ausencia de TWDT, inclusive a SF alto e NbTrans>1.
3. Perda/restauro de cobertura e sessao, airtime efetivo de todos os TX, quota de ACK, cooldown apos reboot e IDs na TTN/backend.
4. Cortes de alimentacao antes/depois de SOS, ACK e reset; nao apagar NVS. Verificar recuperacao da Fase 1.
5. GPS sem fix, UART desligada/religada e NMEA continuo; ADXL pausado/retomado, detecao de queda e ECG, OLED com BPM.
6. Ensaio de 48-72 h com frequencias, lacunas, stacks e heap registados. Medir corrente na placa completa; nao inferir autonomia a partir da reducao de polling.

Nao ligar eletrodos a uma pessoa com circuito ligado a PC/bancada sem isolamento adequado; SEN0213 e usado como prototipo experimental.
