# Testes e validação

## Estado atual

Random Forest V2.1a: 60 árvores, 18 features, janela de 200 amostras a 100 Hz, passo 25, pico >=2 g com `55 <= peak_idx <= 140`, limiar `0,50` e confirmação de duas janelas positivas consecutivas. A configuração atual é `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`; um resultado ML indisponível, inválido ou expirado usa a heurística em fallback.

O perfil de rádio é uma configuração separada: `GUARDIAN_DEMONSTRACAO 1` agenda 1 minuto; o perfil 0 agenda 5 minutos. Ambos respeitam o gate de airtime. ML ativo não significa certificação de produção ou validação clínica.

A estrutura atual é [firmware/ml](../firmware/ml/README.md): calibração, V2, baseline V1 histórico, dependências em [requirements.txt](../firmware/ml/requirements.txt) e [datasets exclusivamente locais](../firmware/ml/datasets/README.md). As auditorias de 8 de dezembro e os resultados intermédios descrevem fases anteriores.

## Validação física do V2.1a na placa

O grupo reportou validação física na placa em modo sombra e modo ativo: repouso estável na mesa com score aproximadamente 0,12–0,15, rejeição de pousagens na mesa, sentar e saltos, e deteção de queda em tempo real. A inferência observada foi aproximadamente 0,6 ms, com `acc_gaps=0` nos excertos reportados. Estes resultados descrevem os cenários funcionais/físicos validados pelo grupo, sem extrapolar uma taxa geral de acerto, cobertura de novos utilizadores ou validação clínica.

| Cenário / indicador | Evidência física reportada |
| --- | --- |
| Modo sombra e modo ativo | Ambos ensaiados na placa; a configuração atualmente instalada seleciona modo 2 e trace 0 |
| Repouso estável na mesa | Score aproximadamente 0,12–0,15, abaixo do limiar 0,50 |
| Pousagens na mesa, sentar e saltos | Rejeição como queda nos cenários descritos pelo grupo |
| Queda em tempo real | Deteção confirmada no ensaio reportado |
| Inferência | Aproximadamente 0,6 ms; o diagnóstico inclui preempções, não mede apenas CPU isolada |
| Continuidade ADXL335 | `acc_gaps=0` nos excertos observados; não equivale a uma medição de duração ilimitada |

A inferência não é a latência do evento até ao alerta: há janela de 200 amostras, passo de 25, confirmação de duas janelas, gestão local de eventos e transporte de rádio. Quedas muito amortecidas com pico inferior a 2 g podem não cumprir a guarda ML. A cobertura de utilizadores continua limitada; o treino final incorporou o antigo holdout episódico, e o [relatório V2.1a](../firmware/ml/v2/RELATORIO_V21A.md) conserva as falhas offline.

## Calibração e contrato ADC

A calibração ADXL335 em seis orientações já está incorporada em [config.h](../firmware/wearable/src/headers/config.h), com `CALIBRACAO_ADXL335_MEDIDA=true`. [accelerometer.cpp](../firmware/wearable/src/cpp/accelerometer.cpp) lê os três eixos sequencialmente sob mutex ADC e aplica `(mV - zero_eixo) / sensibilidade_eixo`, com gravidade e sem clipping.

| Eixo | GPIO / ADC | Zero medido (mV) | Sensibilidade (mV/g) |
| --- | --- | ---: | ---: |
| X | 4 / ADC2 | 1644,127 | 320,862 |
| Y | 34 / ADC1 | 1616,073 | 323,142 |
| Z | 39 / ADC1 | 1736,710 | 318,080 |

A cadência nominal é 100 Hz, com atenuação `ADC_11db`. Cada eixo deve estar entre **100 e 3200 mV, inclusive**: uma leitura fora dessa gama é rejeitada e invalida a continuidade/decisão ML. É uma guarda de qualidade, não um filtro analógico nem uma medição da alimentação. Os condensadores, o breakout, a montagem e a tensão de alimentação são condições físicas a conservar ao reutilizar a calibração. Wi-Fi não é iniciado pelo wearable; X usa ADC2. O ECG usa GPIO36 e alvo de 200 Hz; a aquisição isolada a 200 Hz foi registada em 25 de novembro. O grupo confirmou a leitura ECG/BPM em operação nos ensaios funcionais/físicos do protótipo, sem atribuição de uma nova margem de erro quantitativa.

## Verificação da reorganização — 13 de dezembro de 2026

| Verificação | Resultado |
| --- | --- |
| Integridade dos datasets | 582 ficheiros preservados por SHA-256: V1 85 CSV + 85 logs; V2 114 CSV + 114 JSON + 114 logs; rejeitados 19 de cada formato; backup 13 CSV |
| Configuração e ficheiros protegidos | 112 ficheiros com SHA-256 inalterado, incluindo credenciais, `.env`, TLS, `.agents`, fontes públicas e configuração/headers do wearable |
| Python | 9 testes V2 e 5 testes da recolha passaram; sintaxe de 13 ficheiros verificada |
| Paridade Python/C++ | 7 627 janelas, 199 gravações; zero diferenças de índice do pico, decisão ou confirmação; erro máximo de features 1,2398e-5 e de score 1,1021e-7 |
| Headers instalados | SHA-256 do modelo `3cf98ff1751d03052b7f5d42162337e851b0b0d1099c3076cfd13c8d15897134`, igual ao candidato; features também iguais |
| Testes nativos | 17 variantes passaram, incluindo diagnóstico nos modos 1 e 2; sintaxe do sketch, headers reais RadioLib nos dois perfis e diagrama passaram |
| Backend | 8 testes de configuração passaram; sintaxe JavaScript válida em 69 ficheiros |
| Compilação ESP32 | Arduino-ESP32 3.3.12, `esp32:esp32:esp32`: 453 578 B de programa (34%) e 40 740 B globais (12%); artefactos numa pasta temporária fora do repositório |
| Publicação | Dados privados fora do índice e ignorados; exemplos sanitizados elegíveis; sem commit, push ou upload para a placa |

Foi corrigida uma expectativa antiga do teste de diagnóstico que fixava `mode=1`; o teste agora verifica o modo configurado e a suite cobre também sombra explicitamente. O firmware, `GUARDIAN_FALL_ML_MODE 2`, `GUARDIAN_FALL_ML_TRACE 0` e os headers instalados não foram alterados. Esta validação em software não substitui ensaios físicos.

## Central, drone e protocolo — implementação e cobertura

A existência dos testes abaixo comprova a cobertura definida no repositório, não uma nova execução da suite completa nesta revisão Markdown. Os resultados efetivamente executados na reorganização constam da tabela anterior.

| Percurso | Estado e evidência no código/testes |
| --- | --- |
| Uplink TTN → central | MQTT/TLS, identidade por DevEUI, FPort 3 v1/24 bytes, reconexão e diagnóstico implementados; `ttnMqtt.test.js`, `protocol.test.js`, `identity.test.js` e `http/app.test.js` cobrem o percurso. Percurso integrado com uplink e fix GPS validado funcionalmente/fisicamente pelo grupo |
| Reposição | API HTTPS enfileira FPort 4; central distingue fila TTN da confirmação tipo 5 com o ID da emergência. Cobertura em `ttn/protocol.test.js` e `ttn/wearable.test.js`; o grupo confirmou também o fluxo completo de reposição pelo dashboard no percurso integrado |
| Incidentes e persistência | Deduplicação, restauro, separação real/simulado, permissões e rollback exercitados em `ttn/wearable.test.js` e `http/app.test.js`; PostgreSQL mantém o estado, enquanto `-Demo` usa memória |
| Trabalhos e interface | Associação ótima por heartbeat/proximidade, intervenção do operador em empate, alertas de prazo, catálogo e histórico implementados; `workAssociation.test.js`, `TechnicianWork.test.js` e testes do operador cobrem os contratos |
| Ações offline do técnico | `src/main.jsx` guarda ações no navegador e reconcilia a versão remota; `utils/pendingWork.test.js` cobre a reconciliação. Não é confirmação de execução enquanto a ação aguarda sincronização |
| Simulação empresarial | Criação, controlo, Excel e limpeza do ensaio implementados e cobertos por testes de simulação/API; a origem fictícia permanece explícita |
| Drone | GPS HTTPS autenticado, SDK Tello serializado, recuperação, vídeo MJPEG/FFmpeg, posição manual identificada e execução SITL opcional implementados. Há testes de GPS, gateway, vídeo, comandos, despacho e executor; rede, GNSS, vídeo e voo supervisionado na revisão atual foram também validados fisicamente pelo grupo |

Os nomes de testes nesta tabela são relativos a `central/backend/src/` ou `central/frontend/src/`, conforme o componente. Os guias operacionais são [central](../central/README.md), [protocolo](../protocol/README.md) e [runbook do drone](../central/RUNBOOK-DRONE.md).

## Validações funcionais e físicas concluídas

O grupo confirmou a conclusão dos seguintes ensaios no protótipo. Esta atualização regista a validação funcional/física sem acrescentar datas, margens de erro de BPM, valores de airtime ou durações.

| Área | Estado confirmado pelo grupo |
| --- | --- |
| Hardware e montagem | Breakouts, avisador eletromagnético ativo TMB12A05 no GPIO23, ligações, filtragem e condições elétricas validados na montagem utilizada |
| ECG/BPM | Leitura em operação validada funcionalmente/fisicamente |
| Rádio LoRaWAN/TTN | Percurso integrado validado, incluindo uplink com fix GPS e fluxo completo de reposição pelo dashboard |
| Tello / RoboMaster TT | Revisão atual validada em rede, GNSS, vídeo e voo supervisionado |
| Interface visual | Verificação concluída nos estados e tamanhos de ecrã utilizados pelo grupo |

Nota de nomenclatura: o CAD conserva o nome `prototipo/cad/SEN0218.FCStd`; a documentação identifica o módulo ECG como SEN0213. O ficheiro CAD mantém-se inalterado. A frame FPort 1 antiga é tratada apenas como registo histórico legado no arquivo abaixo.

<a id="confirmações-manuais-necessárias"></a>
## Validação em aberto

### Autonomia real em bateria

A **única validação funcional/física ainda por realizar** é a medição do consumo e da duração contínua em bateria para determinar a autonomia real do protótipo. Não é atribuída uma duração estimada nem um consumo medido nesta revisão.

### Limitações de generalização do V2.1a

A cobertura de utilizadores permanece limitada e quedas muito amortecidas podem não atingir a guarda de pico de 2 g. O treino final incorporou o antigo holdout episódico; os resultados offline e limites de generalização mantêm-se. Estes são limites do modelo, não validações funcionais do protótipo por concluir.

## Arquivo de ensaios anteriores

Os estados seguintes são transcrições das respetivas datas, não o estado atual do projeto. Preservam medições, falhas e limitações sem lhes atribuir os resultados posteriores.

<!-- historical:start -->
<details>
<summary>Registos históricos de novembro e 8 de dezembro de 2026</summary>

### Verificação local de 8 de dezembro de 2026

- Passaram os testes do frontend, a verificação de sintaxe do backend, os testes focados no gateway Tello, vídeo, arranque e destino do proxy GPS, e os descodificadores FPort 2 e 3.
- A suite completa do backend encontrou recusas de acesso em loopback e timeouts TCP/UDP neste ambiente. A validação desta revisão foi feita em software. Os procedimentos com hardware constam dos guias de cada percurso.

## Estado em 28 de novembro de 2026

Os ensaios de 24 e 25 de novembro confirmam componentes e o percurso de rádio isoladamente. O grupo reportou que a central recebeu dados depois de associar o DevEUI e que a emergência se manteve após reiniciar a placa. Falta registar a revisão carregada, a sequência de uplinks e o ID da confirmação de um `RESET_NORMAL` pedido no dashboard.

| Cenário | Resultado esperado | Estado |
| --- | --- | --- |
| Ligação M2 → TTN | Gateway apresenta estado Connected na TTN. | Confirmado pelo utilizador; sem registo de captura neste repositório. |
| Join OTAA e sonda de arranque | Sessão estabelecida e ACK da sonda FPort 3 recebido na placa. | Confirmados no ensaio de rádio de 24 de novembro. [Resultados](../firmware/tests/teste_lora/README.md#resultados-de-24-de-novembro-de-2026) |
| Uplink histórico `TEST` | Texto `TEST` visível na TTN. | Registo apenas no OLED daquele ensaio. O ensaio de 24 de novembro usou FPort 3 e tem evidência própria. |
| Uplink de ensaio GPS + acelerómetro | Evento de dados na aplicação TTN com payload identificável, GPS marcado válido apenas com fix e leituras do acelerómetro descodificáveis. | Quatro uplinks confirmados na TTN, todos sem fix GPS. O quarto contém um valor Y inválido se interpretado em mV; versão exata do firmware por confirmar. |
| DevNonce OTAA | Reinícios e novas tentativas de join usam DevNonces inéditos. | Há pedidos de join aceites. Falta registar a progressão em dois arranques sucessivos sem apagar a NVS. |
| Ingestão de uplink TTN no dashboard | O cliente MQTT recebe o envelope, valida DevEUI/FPort 3, descodifica 24 bytes e atualiza o estado do dispositivo. | Receção reportada após associar o DevEUI. Falta registar as horas de receção e comparar os campos do mesmo evento no Monitor Série, TTN e dashboard. |
| Comando RESET_NORMAL | Operador enfileira payload ASCII em FPort 4. O wearable em Classe C repõe o estado, retoma a Classe A e envia FPort 3 tipo 5 com o ID da emergência. | A consola TTN enfileirou o comando e recebeu a confirmação para o ID `4293900711` no teste isolado de 24 de novembro. A persistência da emergência após reinício foi reportada. Falta documentar a confirmação do comando a partir do dashboard. [Resultados](../firmware/tests/teste_lora/README.md#resultados-de-24-de-novembro-de-2026) |
| SOS | Alerta apresentado na central. | Modelo e simulador FPort 3 exercitados em software; firmware/TTN real por testar. |
| Movimento normal | Sem alerta de queda. | Por testar |
| Impacto sem imobilidade | Sem queda confirmada. | Por testar |
| Queda simulada com imobilidade | Alerta de queda após a janela de cancelamento. | Por testar |
| Suspeita automática cancelada na janela de 7 s | Pressão contínua de 2 s iniciada dentro da janela gera uplink de cancelamento para auditoria. | Em bancada, a pressão curta não cancelou e a iniciada perto do fim cancelou após 2 s. Falta observar o uplink e a auditoria na central. [Teste do botão](../firmware/tests/teste_botao/README.md#resultados-de-24-de-novembro-de-2026) |
| SOS manual | Três cliques consecutivos no estado normal iniciam SOS. Durante a emergência o botão fica sem efeito. | Duas sequências de três cliques reconhecidas no ensaio isolado. Falta verificar o comportamento integrado e a receção na central. [Teste do botão](../firmware/tests/teste_botao/README.md#resultados-de-24-de-novembro-de-2026) |
| Avisador TMB12A05 (GPIO23) | Aviso intermitente na suspeita, SOS em Morse e silêncio aos 30 s de alarme. | Padrões e paragem manual confirmados em bancada. O piezoelétrico também foi ensaiado, com volume muito baixo, e descartado; o TMB12A05 eletromagnético ativo foi escolhido para a montagem final. O corte automático aos 30 s e a audibilidade do TMB12A05 na caixa ficam sem medição separada registada. [Teste do buzzer](../firmware/tests/teste_buzzer/README.md#resultados-de-24-de-novembro-de-2026) |
| OLED | Apresenta arranque, estados dos módulos, suspeita, contagem, cancelamento e emergência. | O utilizador confirmou o funcionamento do OLED num carregamento anterior. Falta registar a sequência de emergência integrada com os estados do firmware atual. [Procedimento](../firmware/tests/README.md#o-que-observar) |
| SEN0213: sinal ECG e BPM | Aquisição a 200 Hz, estimativas comparadas com referência e indicação de valor indisponível. | A 25 de novembro, o teste isolado observou 200 Hz e zero lacunas no excerto analisado, com estimativas intermitentes. Falta comparar com um ritmo conhecido e provocar a alteração experimental de forma controlada. [Teste do ECG](../firmware/tests/teste_ecg/README.md#resultados-de-25-de-novembro-de-2026) |
| GPS NEO-M8N | Posição indisponível sem fix e coordenadas plausíveis quando houver fix. | A 25 de novembro, o teste isolado recebeu NMEA e obteve posição com 8 satélites, confirmada pelo utilizador. Falta captar um uplink com fix proveniente dos sensores físicos do wearable. [Teste do GPS](../firmware/tests/teste_gps/README.md#resultados-de-25-de-novembro-de-2026) |
| Simulação com rádio real | A central vê heartbeat, cancelamento e alarme de teste e confirma uma reposição iniciada pelo operador. | O sketch inclui botão, buzzer e rádio reais e sensores fictícios. O estado de emergência do ensaio pode ser reposto por USB. Falta registar a confirmação remota na central. [Procedimento](../firmware/tests/README.md#simulação-de-ponta-a-ponta) |
| Ensaio conjunto GPS + ADXL335 + SEN0213 | Uplink FPort 2 com 24 bytes, flags de validade para GPS e ECG, e valores comparáveis com o Monitor Série; leituras do ADXL335 avaliadas em ensaio físico. | Código e descodificador preparados; compilação, montagem, upload e receção na TTN por testar. |
| Ensaio FPort 3 com dados fictícios | Até quatro uplinks de 24 bytes, com `payload_hex` do Monitor Série igual aos bytes recebidos na TTN através do SenseCAP. | Compilação local confirmada; utilizador reportou upload concluído na ESP32 pela COM4 em 2026-11-18. Join e receção TTN por confirmar. Não valida sensores nem entrega ao dashboard. |
| Perda de comunicação | Dashboard indica o último contacto e sinaliza a sua falta após o limiar configurado. | Heartbeat de 5 minutos e limiar inicial de 11 minutos. Falta medir a cadência e o airtime no rádio com esta configuração. [Orçamento TTN](gateway.md#limites-e-acesso-aos-dados) |
| Mensagem repetida | Sem duplicação do alerta. | Deduplicação da API exercitada em testes de software; repetição pela TTN real por testar. |
| Trabalho e associação | O técnico marca um ponto. A central associa um único wearable da origem selecionada com heartbeat e GPS elegíveis. | Regras exercitadas em testes automatizados. Falta ensaio integrado com heartbeat real e registo da associação no dashboard. |
| Prazo ultrapassado | O operador recebe um alerta de atraso mesmo sem wearable associado ao trabalho. | Coberto pelos testes do motor. Falta registar a execução com as áreas de técnico e operador e PostgreSQL. |
| Simulação empresarial | Ao terminar, o operador recebe o Excel com as quatro folhas e a central apaga os dados desse ensaio. | Os testes exercitam a geração do relatório, a limpeza e a preservação dos dispositivos externos ao ensaio. Falta registar um ensaio completo com o dashboard e persistência. |

### Verificação local de 28 de novembro

- Passaram os 17 testes e o build do frontend, os formatters FPort 2 e 3, a verificação de sintaxe do backend e a análise do script PowerShell. O build do Vite assinalou um ficheiro JavaScript acima do tamanho recomendado.
- Passaram 70 dos 85 testes do backend. Os 15 restantes encontraram recusas de ligações em `127.0.0.1` ou timeouts de telemetria TCP/UDP neste ambiente.
- O Docker Compose aceitou a configuração. O motor do Docker Desktop recusou acesso nesta sessão, pelo que o arranque com PostgreSQL e os testes de persistência não foram executados nesta revisão.

### Verificação local de 26 de novembro

- Passaram os formatters FPort 3 e FPort 2, os 7 testes do backend dedicados ao MQTT e aos eventos do wearable e os 9 testes do frontend. A verificação de sintaxe do backend e o build do frontend também passaram. O Vite emitiu um aviso sobre um ficheiro JavaScript acima do limite de tamanho recomendado.
- A execução completa dos testes do backend encontrou recusas `EACCES` em ligações a `127.0.0.1` e timeouts nos testes locais de telemetria e UDP. A bateria completa ficou por validar neste ambiente.
- A tentativa de compilar o firmware principal usou o Arduino CLI com `esp32:esp32:esp32` da plataforma 3.3.12. O Windows devolveu o erro 623 ao iniciar `xtensa-esp32-elf-g++`, antes de compilar o sketch. Esta tentativa não produziu um binário.

## Registos anteriores

Em 4 de novembro, a TTN recebeu quatro uplinks de um sketch anterior. Os três primeiros registaram tensões X/Y/Z em mV. Se interpretado nesse formato, o quarto teria Y = 65 117 mV, pelo que a revisão do sketch precisa de confirmação. Todos indicaram ausência de fix. [Ensaio GPS/ADXL335](../firmware/tests/gps_acelerometro_ttn/README.md)

Em cada novo ensaio, registar a data, a revisão do firmware e da central, o cenário, os resultados esperados e observados e as contagens que sustentam cada percentagem. Para ensaios integrados, registar separadamente as horas observadas no Monitor Série, na TTN e no dashboard.

### Plano de calibração dos sensores

- **ADXL335:** confirmar alimentação, massa comum e tensões de saída compatíveis com o ADC da ESP32. Medir em mV cada eixo, com o módulo parado nas seis orientações (+X, −X, +Y, −Y, +Z, −Z), deixando estabilizar e repetindo as leituras. Para cada eixo, calcular `offset = (V+ + V−) / 2` e `sensibilidade = (V+ − V−) / 2` em mV/g; converter por `g = (V − offset) / sensibilidade`. Em repouso, verificar que a norma dos três eixos se aproxima de 1 g nas diferentes orientações. Guardar a tensão de alimentação e a posição do módulo no corpo. Só depois recolher movimentos controlados para definir limiares de possível queda e imobilidade; **não provocar quedas em pessoas**. A [ficha técnica do ADXL335](https://www.analog.com/media/en/technical-documentation/data-sheets/adxl335.pdf) dá 300 mV/g como valor típico a 3 V, não como calibração do módulo montado. A API [Arduino-ESP32 ADC](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/adc.html) disponibiliza `analogReadMilliVolts`.
- **SEN0213:** confirmar a alimentação e o nível da saída analógica; verificar contacto e colocação dos elétrodos, sinal visível, ausência de saturação e lacunas de amostragem. Registar a taxa **real** de amostragem e comparar os intervalos entre picos R e o BPM calculado com uma referência independente ou simulador de ECG, em repouso e com movimento controlado. Marcar BPM como inválido quando não houver sinal fiável; fixar limiares de irregularidade apenas após recolher dados repetidos. O módulo [SEN0213](https://wiki.dfrobot.com/sen0213/) é experimental e não substitui equipamento médico. A calibração neste caso valida qualidade do sinal e algoritmo; não se resume a um offset de tensão.
- **TTN:** para cada uplink de ensaio, guardar sem credenciais o `spreading_factor`, `bandwidth`, `consumed_airtime`, comprimento do payload e hora de receção. O teste de 24 de novembro registou SF9BW125 na sonda e SF7BW125 no alarme e na confirmação. O tempo de rádio e o orçamento diário permanecem por medir. [Limites e instruções](gateway.md#limites-e-acesso-aos-dados)

### Inspeção de 2026-11-09 (sem ensaio físico)

- O sketch foi revisto e recebeu diagnóstico periódico NMEA e registo local das leituras analógicas antes de cada tentativa de uplink. O formato transmitido continua com 20 bytes na porta 1. Este é o comportamento esperado do código, **não um resultado medido na placa**.
- O Arduino CLI está presente na instalação do Arduino IDE, mas neste ambiente não encontrou plataforma ESP32 nem bibliotecas instaladas e não conseguiu obter o índice de bibliotecas por falta de acesso à rede. **Compilação e upload desta versão não concluídos.** Não foi possível observar uma porta série ou executar testes no protótipo.
- Continuam pendentes: confirmar ligações e alimentação dos módulos; recolher `chars`, `frases_com_fix`, `checksum_err`, `fix_recente` e `idade_ms` no Monitor Série; obter um uplink com fix GPS; validar referência e picos do ADXL335; reiniciar sem limpar a NVS e confirmar novo join sem rejeição `DevNonce has already been used`.

### Revisão do formato em 2026-11-09 (sem ensaio físico)

- O sketch passou a marcar o bit 4 do byte 19 para identificar o formato de picos com sinal em mg. Mantém 20 bytes na porta 1. O descodificador TTN só atribui essa unidade a pacotes marcados; os quatro uplinks históricos não têm a marca, pelo que as leituras do acelerómetro ficam sem unidade no descodificador atual. Esta alteração ainda não foi compilada nem carregada na placa; não há uplinks observados deste formato marcado.
- A verificação local do descodificador com payloads sintéticos não valida o sensor, o GPS nem a entrega pela TTN. No próximo ensaio, confirmar que o uplink recebido contém o bit 4 antes de comparar picos de aceleração.

### Ensaio conjunto dos três sensores em 2026-11-09 (sem ensaio físico)

- Foi criado um sketch separado para GPS NEO-M8N, ADXL335 e ECG analógico DFRobot SEN0213, a partir do ensaio LoRaWAN e do código ECG fornecido pelo grupo. O GPIO34 do ECG isolado colidia com o eixo Y do ADXL335; o novo sketch assume GPIO32 para ECG, pendente de confirmação das ligações e dos níveis elétricos.
- O formato novo usa FPort 2 e 24 bytes, com ADC ECG bruto, qualidade preliminar e BPM experimental. A amostragem alvo é 200 Hz, mas a taxa real e o algoritmo têm de ser verificados na placa. Lacunas causadas pelas operações de rádio invalidam o BPM até voltar a haver sinal estável. O descodificador passou em testes locais com payloads sintéticos válidos e inválidos e com os quatro uplinks históricos. A tentativa de compilação parou antes de analisar o sketch: a plataforma `esp32:esp32` não está instalada neste ambiente e o índice Arduino não pôde ser obtido. **Nenhum uplink deste formato foi observado na TTN.**

### Revisão da documentação em 2026-11-10 (sem ensaio físico)

- Os caminhos foram atualizados para `firmware/tests/`. O ensaio de rádio na pasta `ttn_dados_3_sensores` envia apenas `TEST`; o nome da pasta não descreve o conteúdo do sketch. Os três ensaios LoRaWAN precisam de fazer coincidir o nome da pasta com o ficheiro `.ino` principal para abertura direta no Arduino IDE; no ensaio GPS/ADXL335 há ainda dois ficheiros `.ino` que não devem ser compilados juntos.
- Esta revisão corrige documentação e links. Não acrescenta compilação, upload, medições de sensores nem uplinks observados na TTN.

### Firmware modular em 2026-11-14 (sem ensaio físico)

- Foi criado o firmware em `firmware/src/`, agora em [`firmware/wearable/`](../firmware/wearable/README.md), com módulos dos três sensores, tarefas FreeRTOS, botão, buzzer, OLED, fila LoRaWAN e payload versionado de 24 bytes na porta 3. O `credentials.h` local está ignorado pelo Git. Os quatro uplinks históricos precedem esta versão.
- O GPIO35 usado para ADXL335 X nos testes antigos é ADC da bateria no mapa LILYGO; o GPIO32 usado para ECG está associado ao DIO2 do rádio. O firmware novo propõe X/Y/Z em GPIO4/34/39, ECG em GPIO36, botão em GPIO13 e buzzer em GPIO23. **Pinagem, alimentação, tipo de buzzer e leituras pendentes de confirmação física.**
- O formatter FPort 3 passou com payloads sintéticos e inválidos. O comando equivalente na estrutura atual é `node firmware/wearable/js/test_formatter.js`. Naquela sessão, a falta da plataforma ESP32 e das bibliotecas impediu a compilação. A integração do backend com FPort 3 ainda estava pendente nessa data.
- Ensaio necessário: verificar início automático da monitorização ao ligar a placa e SOS manual por três cliques consecutivos; buzzer 0,5 s/1 s durante 7 s e SOS Morse + 1 s/5 s até 30 s; cancelamento auditável com pressão contínua de 2 s dentro da janela; confirmar que o botão não altera uma emergência ativa; testar `RESET_NORMAL` em Classe C e a confirmação tipo 5; prioridade em concorrência; heartbeat de 5 min; reinício, sessão e DevNonce quando houver novo join; cadências e lacunas ECG/ADXL durante OTAA/uplinks; fix GPS e idade; calibração dos sensores e falsos alarmes. Registar tempos observados na TTN e no dashboard separadamente.
- Simular falha prolongada de rede e vários eventos para medir a perda possível nas filas limitadas em RAM; repetir após reinício. O êxito local de `sendReceive` não confirma receção na TTN, pois os uplinks são não confirmados.

### Registo histórico da central em 2026-11-17 (estado nessa data; sem novo ensaio físico)

- Naquela data, o backend validava quatro tipos de evento FPort 3 e o simulador permitia observar heartbeats, SOS manual, alarme automático, cancelamento auditável, ausência de contacto e histórico no dashboard. Estes dados de demonstração são fictícios; não representam uplinks recebidos da LILYGO. A versão atual inclui também o evento `reset_normal` tipo 5.
- A receção MQTT da TTN, o descodificador binário e o pedido de `RESET_NORMAL` foram acrescentados depois deste ensaio, com os resultados mais recentes na tabela acima.
- A organização descrita nessa data era `firmware/src/`; a estrutura atual do sketch principal está em `firmware/wearable/`. A reorganização não é evidência de compilação nem de funcionamento físico.
- Verificação local de software: 68 testes do backend e 9 do frontend passaram; a verificação de sintaxe do backend, o build do frontend e o teste sintético do formatter FPort 3 também passaram. O atalho `central/iniciar-dashboard.ps1` iniciou e parou os serviços de demonstração em `127.0.0.1`. Os testes da API precisam de portas loopback disponíveis; a primeira tentativa no ambiente restrito falhou com `EACCES`, e a repetição com acesso local passou. Nenhum destes resultados valida sensores, rádio ou TTN.

Preencher durante os ensaios: contagens de acertos, falhas e falsos alarmes; mensagens enviadas e recebidas; tempo entre evento e apresentação do alerta; qualidade do ECG em movimento; validade e plausibilidade das posições GPS; limitações observadas.

Não colocar neste repositório registos biométricos identificáveis de voluntários. Usar dados fictícios nos exemplos de software.

### Ensaio de uplink FPort 3 fictício preparado em 2026-11-18

- Foi criado um [sketch isolado](../firmware/tests/uplink_simulado_fport3/README.md) que prepara quatro tentativas de uplink FPort 3 com GPS/BPM inventados, sem ler sensores. A RadioLib 8 guarda a persistência OTAA e a sessão nas chaves `persist_v8` e `session_v8` do namespace NVS `lorawan`; o formato antigo `nonces` não é migrado e bloqueia o join quando é o único presente. Os IDs de ensaio usam outro namespace. O código limita o tráfego a quatro tentativas por arranque.
- **Compilação local confirmada em 2026-11-18:** Arduino CLI, placa `esp32:esp32:esp32` da plataforma ESP32 3.3.12 e RadioLib 8.0.0; 345 614 bytes de programa (26%) e 26 308 bytes de variáveis globais (8%). Foram resolvidos os erros da API antiga de nonces e da inicialização SX1276. Join e receção pelo SenseCAP/TTN ainda precisam de prova no Monitor Série e em Live data. A integração MQTT e a apresentação destes uplinks no dashboard continuam pendentes.
- **Upload reportado pelo utilizador em 2026-11-18:** compilação do sketch de teste com 345 806 bytes de programa e 26 308 bytes de variáveis globais; `esptool` ligou à ESP32 na COM4, verificou a imagem na flash e terminou com `Hard resetting via RTS pin`. Isto confirma o carregamento, não o join ou a entrega dos uplinks. O OLED manteve o aspeto anterior; o sketch de teste não o inicializa nem escreve nele. Falta recolher a saída do Monitor Série e os eventos Live data da TTN.
- **Monitor Série reportado em 2026-11-18:** `NVS: persistencia RadioLib 8 restaurada`, `Join aceite localmente; verificar na TTN`, primeira tentativa de heartbeat FPort 3 com `payload_hex=010400030000000000000000024EDAFCFF748B9C48460200` e `RadioLib aceitou o uplink: 0`. O utilizador não observou evento na TTN. Este registo **não prova que houve novo JoinRequest**: a versão carregada restaurava também a sessão e a RadioLib podia devolver `RADIOLIB_LORAWAN_SESSION_RESTORED` sem transmitir join. Também não prova que o uplink chegou ao gateway. O diagnóstico atualizado restaura apenas a persistência OTAA, exige novo join e imprime `f_cnt`, frequência e DR. Compilou localmente com ESP32 3.3.12 e RadioLib 8.0.0 (345 522 bytes de programa; 26 308 bytes de variáveis globais); ainda não foi carregado nem ensaiado na placa.

### Compatibilidade da RadioLib no firmware principal em 2026-11-18

- O erro de compilação reportado para `firmware/src/src/cpp/lorawan.cpp` mostrava chamadas à API antiga de nonces e `radio.begin(868.0)`, incompatíveis com a RadioLib 8 instalada. O módulo foi adaptado para os callbacks de persistência e sessão e para `ConfigLoRa_t`. Buffers NVS antigos não são migrados automaticamente.
- A tentativa de compilação local do firmware principal com ESP32 3.3.12 parou em `display.cpp` porque faltava a biblioteca Adafruit GFX nessa instalação.

### Arranque automático do firmware principal em 2026-11-18

- Registo histórico: a sequência clique + pressão de 1,5 s foi retirada. Pelo código da altura, os sensores e a tarefa LoRaWAN iniciavam ao ligar a placa; o botão servia SOS manual e cancelamento da suspeita automática. A regra atual é três cliques consecutivos para SOS manual e pressão contínua de 2 s durante a janela para cancelar suspeita. Um botão já premido durante o arranque não gera SOS até ser solto e premido novamente.
- Naquele dia, a compilação local voltou a parar em `display.cpp` pela ausência da Adafruit GFX. Os ensaios de bancada mais recentes estão registados na tabela acima.

</details>
<!-- historical:end -->
