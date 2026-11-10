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
| SOS | Alerta apresentado na central. | Por testar |
| Movimento normal | Sem alerta de queda. | Por testar |
| Impacto sem imobilidade | Sem queda confirmada. | Por testar |
| Queda simulada com imobilidade | Alerta de queda após a janela de cancelamento. | Por testar |
| Suspeita cancelada | Evento de cancelamento; sem queda confirmada. | Por testar |
| SEN0213: sinal ECG e elétrodos | Sinal analisável apenas com montagem e contacto adequados; BPM inválido quando não houver sinal suficiente. | Por testar; verificar se o módulo expõe indicação de elétrodos desligados. |
| GPS NEO-M8N | Posição marcada inválida sem fix e coordenadas plausíveis quando houver fix. | Quatro uplinks sem fix; ligação, alimentação e receção NMEA por testar. |
| Ensaio conjunto GPS + ADXL335 + SEN0213 | Uplink FPort 2 com 24 bytes, flags de validade para GPS e ECG, e valores comparáveis com o Monitor Série; leituras do ADXL335 avaliadas em ensaio físico. | Código e descodificador preparados; compilação, montagem, upload e receção na TTN por testar. |
| Perda de comunicação | Dashboard indica último contacto e ausência de dados novos. | Por testar |
| Mensagem repetida | Sem duplicação do alerta. | Por testar |

## Resultados

O diagrama do grupo seleciona DFRobot SEN0213, ADXL335, NEO-M8N e botões SOS/«Estou bem». A identificação anterior do GPS foi u-blox NEO-M8N-0-10; confirmar a etiqueta do módulo. No próximo ensaio, registar as ligações reais, a tensão de alimentação do ADXL335, os contadores NMEA no Monitor Série, o estado de fix, as leituras em repouso e em movimento, e o payload descodificado na TTN. Os formatos de teste estão nos READMEs do [ensaio GPS/ADXL335](../firmware/tests/gps_acelerometro_ttn/README.md) e do [ensaio conjunto](../firmware/tests/tres_sensores_ttn/README.md). Nenhum substitui o contrato final do wearable descrito em [`../protocol/README.md`](../protocol/README.md).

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

Preencher durante os ensaios: contagens de acertos, falhas e falsos alarmes; mensagens enviadas e recebidas; tempo entre evento e apresentação do alerta; qualidade do ECG em movimento; validade e plausibilidade das posições GPS; limitações observadas.

Não colocar neste repositório registos biométricos identificáveis de voluntários. Usar dados fictícios nos exemplos de software.
