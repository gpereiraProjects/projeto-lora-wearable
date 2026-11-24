# LoRa Guardian

Protótipo académico para acompanhar um trabalhador isolado. O wearable usa uma LILYGO LoRa V1.3 (ESP32/SX1276), ECG analógico DFRobot SEN0213, acelerómetro ADXL335, GPS NEO-M8N, OLED, botão e buzzer. Comunica por LoRaWAN através de um gateway SenseCAP M2 para a The Things Stack (TTN) e para a central.

## Estado atual — 23-11-2026

- O contrato do wearable usa **FPort 3** para uplinks de 24 bytes e **FPort 4** para o comando de aplicação `RESET_NORMAL`. O FPort identifica o tipo de payload LoRaWAN; não é uma porta TCP/UDP. Consulte [protocolo](protocol/README.md).
- O backend já contém uma ligação MQTT de saída para receber e descodificar uplinks FPort 3 da TTN e o percurso do dashboard para enfileirar `RESET_NORMAL`. A ligação real requer configuração e chave MQTT no backend, mas não um endpoint HTTPS público. A resposta da API TTN confirma que o comando entrou na fila, não que chegou ao wearable.
- Em emergência, o firmware pretende mudar para Classe C; o regresso a Classe A e ao estado normal só é confirmado por um uplink FPort 3 tipo 5 com o identificador da emergência. A configuração Classe C na TTN e o ensaio de rádio fim a fim ainda estão pendentes.
- O botão no firmware atual requer três cliques consecutivos para SOS manual. Durante a janela de suspeita automática, uma pressão contínua de 2 s cancela a suspeita. O botão não cancela uma emergência ativa; essa reposição é feita pelo operador através de `RESET_NORMAL`.
- As alterações recentes do firmware e da central ainda precisam de compilação/execução e validação integrada na placa. Os quatro uplinks TTN de 4 de novembro e o ensaio fictício de 18 de novembro são resultados históricos de sketches anteriores, não validação desta versão.

Consulte [estado de validação](docs/validation.md), [ligações físicas](hardware/wiring.md) e [guia do firmware](firmware/wearable/README.md). O GPS ainda não tem fix comprovado nos uplinks documentados; calibração de sensores, comportamento do botão, buzzer, Classe C e reset remoto permanecem por validar no hardware.

O SenseCAP M2 foi reportado como **Connected** na TTN, e quatro uplinks de sketches anteriores chegaram à aplicação em 4 de novembro. Esses registos confirmam ensaios anteriores do percurso rádio, não os sensores nem o firmware atual. O Tello continua previsto apenas para demonstração supervisionada, se a integração for concluída; as experiências de [ArduPilot SITL](central/backend/docs/sitl-execution.md) e [GPS do RoboMaster TT por HTTPS](central/backend/docs/esp32-tt-https.md) são separadas e não validam o Tello nem o wearable.

## Iniciar o dashboard

No PowerShell, a partir desta pasta, executar `./central/iniciar-dashboard.ps1`. O script inicia backend e dashboard em modo de demonstração em `http://127.0.0.1:5173/`. O modo de demonstração usa dados em memória. Para receber mensagens TTN reais, configurar a ligação MQTT de saída conforme o [README do dashboard](central/frontend/README.md#receber-dados-reais-da-ttn-por-mqtt).

## Organização

| Local | Conteúdo |
| --- | --- |
| [`firmware/wearable/`](firmware/wearable/README.md) | Firmware modular e instruções do wearable. |
| [`firmware/tests/`](firmware/tests/) | Sketches e ensaios anteriores/isolados. |
| [`central/`](central/README.md) | Backend, integração TTN e dashboard. |
| [`protocol/`](protocol/README.md) | Contrato FPort 3/FPort 4 entre wearable e central. |
| [`hardware/`](hardware/) | Componentes e ligações físicas. |
| [`docs/`](docs/) | Arquitetura, gateway e validação. |

## Próximos passos

1. Confirmar pinagem, alimentação e montagem física dos sensores e periféricos.
2. Compilar e carregar `firmware/wearable/wearable.ino`; observar o Monitor Série e o OLED.
3. Validar ECG, ADXL335, GPS, botão, buzzer, filas e persistência após reinício.
4. Configurar a chave MQTT TTN, FPort e Classe C; validar uplink e `RESET_NORMAL` fim a fim.
5. Registar os resultados observados em [`docs/validation.md`](docs/validation.md), distinguindo ensaios antigos dos atuais.

Não publicar chaves LoRaWAN, tokens, palavras-passe ou dados biométricos identificáveis no repositório.
