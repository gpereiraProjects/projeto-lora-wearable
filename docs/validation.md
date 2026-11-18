# Testes e validação

**Estado: gateway ligado à TTN, OTAA aceite e quatro uplinks de dados da LILYGO confirmados através do SenseCAP em 2026-11-04.** Os três primeiros payloads recebidos na aplicação `grupo4-pratica2` tinham tensões analógicas X/Y/Z em mV. No quarto, se usado esse formato, Y seria 65 117 mV, valor inválido; é necessário confirmar a versão de firmware antes de atribuir unidades. Todos indicaram GPS sem fix. Isto confirma a cadeia end device → gateway → TTN, mas não valida ainda uma posição GPS nem a calibração do ADXL335. Registar para cada ensaio a data, a versão do firmware e da central, o cenário, o resultado esperado e o observado. Indicar sempre quantos ensaios sustentam cada percentagem.

| Cenário | Resultado esperado | Estado |
| --- | --- | --- |
| Ligação M2 → TTN | Gateway apresenta estado Connected na TTN. | Confirmado pelo utilizador; sem registo de captura neste repositório. |
| Entrada da LILYGO na TTN | JoinRequest aceite e JoinAccept encaminhado para o dispositivo registado. | Confirmado em capturas da consola TTN; gateway SenseCAP recebeu um JoinRequest e enviou um downlink. Receção do JoinAccept pela placa reportada pelo OLED, sem registo de Monitor Série. |
| Uplink de teste LoRaWAN | Evento uplink `TEST` visível na aplicação TTN, com metadados do gateway. | Pendente: OLED reportou envio, mas não há uplink visível na captura. |
| Uplink de ensaio GPS + acelerómetro | Evento de dados na aplicação TTN com payload identificável, GPS marcado válido apenas com fix e leituras do acelerómetro descodificáveis. | Quatro uplinks confirmados na TTN, todos sem fix GPS. O quarto contém um valor Y inválido se interpretado em mV; versão exata do firmware por confirmar. |
| DevNonce OTAA | Reinícios e novas tentativas de join usam DevNonces inéditos. | Falha anterior `DevNonce has already been used`. Depois houve joins aceites e uplinks, mas a persistência da versão atual ainda precisa de teste após reinício sem reset na TTN. |
| Entrega MQTT à central | Backend recebe, descodifica e guarda o uplink. | Por implementar e testar |
| SOS | Alerta apresentado na central. | Modelo e simulador FPort 3 exercitados em software; firmware/TTN real por testar. |
| Movimento normal | Sem alerta de queda. | Por testar |
| Impacto sem imobilidade | Sem queda confirmada. | Por testar |
| Queda simulada com imobilidade | Alerta de queda após a janela de cancelamento. | Por testar |
| Suspeita automática cancelada na janela de 7 s | Pressão iniciada antes de 7 s e mantida 2,5 s gera uplink FPort 3 de cancelamento auditável, sem emergência ativa. | Código preparado; por compilar, carregar e observar na TTN/central. |
| SOS manual | Uplink imediato, sem cancelamento; buzzer toca SOS em Morse e silencia após 30 s. | Código preparado; por compilar, carregar e observar. |
| SEN0213: sinal ECG e elétrodos | Sinal analisável apenas com montagem e contacto adequados; BPM inválido quando não houver sinal suficiente. | Por testar; verificar se o módulo expõe indicação de elétrodos desligados. |
| GPS NEO-M8N | Posição marcada inválida sem fix e coordenadas plausíveis quando houver fix. | Quatro uplinks sem fix; ligação, alimentação e receção NMEA por testar. |
| Ensaio conjunto GPS + ADXL335 + SEN0213 | Uplink FPort 2 com 24 bytes, flags de validade para GPS e ECG, e valores comparáveis com o Monitor Série; leituras do ADXL335 avaliadas em ensaio físico. | Código e descodificador preparados; compilação, montagem, upload e receção na TTN por testar. |
| Ensaio FPort 3 com dados fictícios | Até quatro uplinks de 24 bytes, com `payload_hex` do Monitor Série igual aos bytes recebidos na TTN através do SenseCAP. | Compilação local confirmada; utilizador reportou upload concluído na ESP32 pela COM4 em 2026-11-18. Join e receção TTN por confirmar. Não valida sensores nem entrega ao dashboard. |
| Perda de comunicação | Dashboard indica último contacto e ausência de dados novos. | Limiar configurável e pausa de dispositivo simulado implementados; percurso físico por testar. |
| Mensagem repetida | Sem duplicação do alerta. | Deduplicação da API exercitada em testes de software; repetição pela TTN real por testar. |

## Resultados

O diagrama anterior do grupo mostra DFRobot SEN0213, ADXL335, NEO-M8N e dois botões; a decisão mais recente é usar **um botão** para ativação, SOS manual e cancelamento de suspeita automática. A identificação anterior do GPS foi u-blox NEO-M8N-0-10; confirmar a etiqueta do módulo. No próximo ensaio, registar as ligações reais, a tensão de alimentação do ADXL335, os contadores NMEA no Monitor Série, o estado de fix, as leituras em repouso e em movimento, e o payload descodificado na TTN. Os formatos dos ensaios antigos estão nos READMEs do [ensaio GPS/ADXL335](../firmware/tests/gps_acelerometro_ttn/README.md) e do [ensaio conjunto](../firmware/tests/tres_sensores_ttn/README.md). O contrato novo está em [`../protocol/README.md`](../protocol/README.md).

### Plano de calibração dos sensores (ainda sem ensaio físico)

- **ADXL335:** confirmar alimentação, massa comum e tensões de saída compatíveis com o ADC da ESP32. Medir em mV cada eixo, com o módulo parado nas seis orientações (+X, −X, +Y, −Y, +Z, −Z), deixando estabilizar e repetindo as leituras. Para cada eixo, calcular `offset = (V+ + V−) / 2` e `sensibilidade = (V+ − V−) / 2` em mV/g; converter por `g = (V − offset) / sensibilidade`. Em repouso, verificar que a norma dos três eixos se aproxima de 1 g nas diferentes orientações. Guardar a tensão de alimentação e a posição do módulo no corpo. Só depois recolher movimentos controlados para definir limiares de possível queda e imobilidade; **não provocar quedas em pessoas**. A [ficha técnica do ADXL335](https://www.analog.com/media/en/technical-documentation/data-sheets/adxl335.pdf) dá 300 mV/g como valor típico a 3 V, não como calibração do módulo montado. A API [Arduino-ESP32 ADC](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/adc.html) disponibiliza `analogReadMilliVolts`.
- **SEN0213:** confirmar a alimentação e o nível da saída analógica; verificar contacto e colocação dos elétrodos, sinal visível, ausência de saturação e lacunas de amostragem. Registar a taxa **real** de amostragem e comparar os intervalos entre picos R e o BPM calculado com uma referência independente ou simulador de ECG, em repouso e com movimento controlado. Marcar BPM como inválido quando não houver sinal fiável; fixar limiares de irregularidade apenas após recolher dados repetidos. O módulo [SEN0213](https://wiki.dfrobot.com/sen0213/) é experimental e não substitui equipamento médico. A calibração neste caso valida qualidade do sinal e algoritmo; não se resume a um offset de tensão.
- **TTN:** para cada uplink de ensaio, guardar sem credenciais o `spreading_factor`, `bandwidth`, `consumed_airtime`, comprimento do payload e hora de receção. Calcular o custo diário dos heartbeats e reservar margem para eventos; consultar [limites e instruções](gateway.md#limites-e-acesso-aos-dados). Nenhum valor de taxa de rádio foi ainda observado e registado aqui.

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

- Foi criado o firmware em [`../firmware/src/`](../firmware/src/README.md), com módulos dos três sensores, tarefas FreeRTOS, botão, buzzer, OLED, fila LoRaWAN e payload versionado de 24 bytes na porta 3. O `credentials.h` local está ignorado pelo Git. Os quatro uplinks históricos **não** pertencem a esta versão.
- O GPIO35 usado para ADXL335 X nos testes antigos é ADC da bateria no mapa LILYGO; o GPIO32 usado para ECG está associado ao DIO2 do rádio. O firmware novo propõe X/Y/Z em GPIO4/34/39, ECG em GPIO36, botão em GPIO13 e buzzer em GPIO23. **Pinagem, alimentação, tipo de buzzer e leituras pendentes de confirmação física.**
- O formatter FPort 3 passou no teste local `node firmware/src/js/test_formatter.js` com payloads sintéticos e inválidos. O Arduino CLI está disponível, mas sem plataforma ESP32 nem bibliotecas e não consegue obter o índice por falta de acesso à rede; **compilação, upload e teste TTN desta versão não realizados**. À data, a integração do backend com FPort 3 continuava pendente; ver a atualização de 2026-11-17 abaixo.
- Ensaio necessário: verificar início automático da monitorização ao ligar a placa e SOS manual por uma pressão, sem cancelamento; buzzer 0,5 s/1 s durante 7 s e SOS Morse + 1 s/5 s até 30 s; cancelamento auditável com pressão de 2,5 s iniciada antes do limite; prioridade em concorrência; heartbeat de 30 min; reinício, sessão e DevNonce quando houver novo join; cadências e lacunas ECG/ADXL durante OTAA/uplinks; fix GPS e idade; calibração dos sensores e falsos alarmes. Registar tempos observados na TTN e no dashboard separadamente.
- Simular falha prolongada de rede e vários eventos para medir a perda possível nas filas limitadas em RAM; repetir após reinício. O êxito local de `sendReceive` não confirma receção na TTN, pois os uplinks são não confirmados.

### Estado da central em 2026-11-17 (sem novo ensaio físico)

- O backend valida os quatro tipos de evento FPort 3 e o simulador permite observar heartbeats, SOS manual, alarme automático, cancelamento auditável, ausência de contacto e histórico no dashboard. O operador alterna entre **Simulação** e **Real**. Estes dados de demonstração são fictícios; não representam uplinks recebidos da LILYGO.
- A receção MQTT da aplicação TTN e o descodificador binário FPort 3 no backend continuam por implementar. Não foi observado novo uplink FPort 3, fix GPS, calibração dos sensores ou reinício OTAA com DevNonce persistido.
- A organização atual de `firmware/src/` coloca o sketch e o README na raiz, módulos C++ em `src/cpp/`, cabeçalhos em `src/headers/` e formatters JavaScript em `js/`. Esta reorganização não é evidência de compilação nem de funcionamento físico.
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
- A tentativa de compilação local do firmware principal com ESP32 3.3.12 parou em `display.cpp` porque este ambiente não tem a biblioteca `Adafruit_GFX.h`. Por isso, **a compilação completa do firmware principal ainda não foi confirmada** após a correção. Upload, join, reinício e uplinks reais continuam por testar.

### Arranque automático do firmware principal em 2026-11-18

- A sequência clique + pressão de 1,5 s foi retirada. Pelo código atual, os sensores e a tarefa LoRaWAN iniciam ao ligar a placa; o botão passa a servir apenas SOS manual e cancelamento da suspeita automática. Os primeiros 10 s continuam reservados à avaliação experimental do sinal ECG. Um botão já premido durante o arranque não gera SOS até ser solto e premido novamente.
- Esta alteração ainda não foi observada na LILYGO. A compilação local voltou a parar em `display.cpp` pela ausência de `Adafruit_GFX.h`; a execução e as temporizações dependem de teste físico.
