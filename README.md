# LoRa Guardian

Protótipo académico para acompanhar um trabalhador isolado. O wearable usa uma LILYGO LoRa V1.3 (ESP32/SX1276), ECG analógico DFRobot SEN0213, acelerómetro ADXL335, GPS NEO-M8N, OLED, botão e buzzer. Comunica por LoRaWAN através de um gateway SenseCAP M2 para a The Things Stack (TTN) e para a central.

## Estado em 26 de novembro de 2026

- O wearable envia telemetria e eventos de 24 bytes em **FPort 3**. Durante uma emergência persistente, muda para Classe C para receber `RESET_NORMAL` em **FPort 4**. O regresso ao estado normal é confirmado à central por um uplink tipo 5 com o ID da emergência. [Protocolo](protocol/README.md)
- O backend recebe uplinks por **MQTT com TLS**, a partir de uma ligação de saída para a TTN. O operador enfileira `RESET_NORMAL` pela API HTTPS da TTN. O estado «na fila TTN» indica que o comando foi aceite para envio. O estado «confirmado pelo wearable» exige o uplink correspondente. [Configuração da central](central/backend/TTN_DOWNLINK.md)
- Três cliques consecutivos pedem SOS manual. Uma pressão contínua de 2 s, iniciada dentro da janela de 7 s, cancela uma suspeita automática. Uma emergência ativa mantém-se até à reposição pelo operador.
- Em **24 de novembro**, os testes de bancada confirmaram o botão, os padrões sonoros e o percurso LILYGO ↔ SenseCAP M2 ↔ TTN para OTAA, ACK da sonda de arranque, alarme fictício e `RESET_NORMAL` com a respetiva confirmação. Em **25 de novembro**, o GPS isolado obteve uma posição compatível com o local e o ECG isolado manteve 200 Hz sem lacunas no excerto registado, com estimativas de BPM intermitentes. [Resultados e pendências](docs/validation.md)

Falta documentar o percurso integrado desde o wearable até ao dashboard e de volta à placa pelo comando do operador. A calibração dos sensores, a exatidão dos BPM e a autonomia também ficam por validar. Consulte as [ligações físicas](hardware/wiring.md) e o [guia do firmware](firmware/wearable/README.md).

O apoio por drone tem três percursos experimentais. O [ArduPilot SITL](central/backend/docs/sitl-execution.md) executa missões simuladas. O [RoboMaster TT com GPS](central/backend/docs/esp32-tt-gps.md) envia telemetria para a central por HTTPS. O [diagnóstico do Tello](central/backend/docs/tello-ground-test.md) verifica comunicação e vídeo no solo e aguarda ensaio físico.

## Iniciar o dashboard

No PowerShell, a partir desta pasta, executar `./central/iniciar-dashboard.ps1`. O script inicia backend e dashboard em `http://127.0.0.1:5173/` com armazenamento em memória. Selecionar **Simulação** para usar o simulador do dashboard ou **Real** para observar uplinks recebidos da TTN. O modo Real requer a [configuração MQTT do backend](central/frontend/README.md#receber-dados-reais-da-ttn-por-mqtt), mesmo com armazenamento em memória.

## Organização

| Local | Conteúdo |
| --- | --- |
| [`firmware/wearable/`](firmware/wearable/README.md) | Firmware modular e instruções do wearable. |
| [`firmware/tests/`](firmware/tests/README.md) | Testes isolados de periféricos e ensaio integrado com sensores simulados. |
| [`central/`](central/README.md) | Backend, integração TTN e dashboard. |
| [`protocol/`](protocol/README.md) | Contrato FPort 3/FPort 4 entre wearable e central. |
| [`hardware/`](hardware/) | Componentes e ligações físicas. |
| [`docs/`](docs/) | Arquitetura, gateway e validação. |

## Próximos passos

1. Executar o [ensaio integrado com sensores simulados](firmware/tests/README.md#simulação-de-ponta-a-ponta) numa central de teste. Comparar o evento do Monitor Série com a TTN e o dashboard. Pedir `RESET_NORMAL` pelo dashboard e verificar a confirmação com o mesmo ID.
2. Repetir a validação com o firmware principal e os sensores físicos. Confirmar as leituras durante tráfego LoRaWAN, a recuperação após reinício e a supervisão da emergência no OLED.
3. Registar os resultados e as versões ensaiadas em [`docs/validation.md`](docs/validation.md).

Não publicar chaves LoRaWAN, tokens, palavras-passe ou dados biométricos identificáveis no repositório.
