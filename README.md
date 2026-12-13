# LoRa Guardian

Protótipo académico para acompanhar um trabalhador isolado. O wearable usa uma LILYGO LoRa V1.3 (ESP32/SX1276), ECG analógico DFRobot SEN0213, acelerómetro ADXL335, GPS NEO-M8N, OLED, botão e buzzer. Comunica por LoRaWAN através de um gateway SenseCAP M2 para a The Things Stack (TTN) e para a central.

## Estado da implementação

- O wearable agenda heartbeats de **1 minuto em demonstração** (perfil por omissão) ou **5 minutos em produção**, sujeitos ao orçamento de rádio. Envia mensagens **FPort 3** de 24 bytes. Durante uma emergência persistente, suspende o heartbeat periódico e muda para Classe C para receber `RESET_NORMAL` em **FPort 4**. A confirmação regressa à central num uplink tipo 5 com o ID da emergência. [Protocolo](protocol/README.md) · [Perfis de firmware](firmware/wearable/README.md#compilar-e-selecionar-o-perfil)
- O backend recebe uplinks por **MQTT com TLS**, a partir de uma ligação de saída para a TTN. O operador enfileira `RESET_NORMAL` pela API HTTPS da TTN. O estado «na fila TTN» indica que o comando foi aceite para envio. O estado «confirmado pelo wearable» exige o uplink correspondente. [Configuração da central](central/backend/TTN_DOWNLINK.md)
- Três cliques consecutivos pedem SOS manual. Uma pressão contínua de 2 s, iniciada dentro da janela de 7 s, cancela uma suspeita automática. Uma emergência ativa mantém-se até à reposição pelo operador.
- O técnico marca o local e a duração do trabalho. O backend faz a atribuição por proximidade dos heartbeats e pede confirmação ao operador quando há várias atribuições ótimas. A central sinaliza atrasos mesmo com associação pendente. O operador pode combinar dados reais e simulados, gerir o catálogo e exportar o Excel do ensaio empresarial. [Percursos do dashboard](central/frontend/README.md)
- Em **24 de novembro**, os testes de bancada confirmaram o botão, os padrões sonoros e o percurso LILYGO ↔ SenseCAP M2 ↔ TTN para OTAA, ACK da sonda de arranque, alarme fictício e `RESET_NORMAL` com a respetiva confirmação. Em **25 de novembro**, o GPS isolado obteve uma posição compatível com o local e o ECG isolado manteve 200 Hz sem lacunas no excerto registado, com estimativas de BPM intermitentes. [Resultados e pendências](docs/validation.md)

O grupo reportou receção de dados no dashboard após associar o DevEUI e a manutenção da emergência após reiniciar a placa. Falta registar um ensaio que acompanhe o mesmo ID de evento desde o wearable até ao dashboard e de volta à placa após o pedido do operador. A calibração dos sensores, a exatidão dos BPM e a autonomia também ficam por validar. [Validação](docs/validation.md) · [Pinagem](hardware/wiring.md)

A área **Drone** reúne [ArduPilot SITL](central/backend/docs/sitl-execution.md), [GPS do RoboMaster TT via HTTPS](central/backend/docs/esp32-tt-gps.md) e a consola SDK do Tello com vídeo. Os comandos físicos do Tello estão bloqueados por omissão. [Runbook do drone](central/RUNBOOK-DRONE.md)

## Modelo de queda e dados locais

O wearable usa V2.1a: 18 features, 60 árvores, janela de 200 amostras a 100 Hz, passo 25 e confirmação de duas janelas positivas. A configuração atual é `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`. Os headers instalados permanecem em `firmware/wearable/src/headers/fall_ml/`; o pipeline está em [firmware/ml](firmware/ml/README.md), com [dependências Python](firmware/ml/requirements.txt) e [estrutura dos datasets locais](firmware/ml/datasets/README.md). O modo ativo é experimental e exige ensaios físicos independentes.

## Iniciar o dashboard

No PowerShell, a partir desta pasta, executar `.\central\iniciar-dashboard.ps1`. O script prepara o PostgreSQL no Docker e abre o dashboard em `http://127.0.0.1:5173/`. Usar `-Demo` para armazenamento em memória. Os filtros **Real**, **Simulação** e **Ambos** controlam os dados apresentados. Para receber dados da TTN é preciso configurar MQTT no backend. [Arranque com o Docker](central/README.md#arranque-com-o-docker) · [Configuração MQTT](central/frontend/README.md#receber-dados-reais-da-ttn-por-mqtt)

## Organização

| Local | Conteúdo |
| --- | --- |
| [`firmware/wearable/`](firmware/wearable/README.md) | Firmware modular e instruções do wearable. |
| [`firmware/ml/`](firmware/ml/README.md) | Calibração, treino V2.1a, baseline V1 histórico e guia dos datasets privados. |
| [`firmware/tests/`](firmware/tests/README.md) | Testes isolados de periféricos e ensaio integrado com sensores simulados. |
| [`central/`](central/README.md) | Backend, integração TTN e dashboard. |
| [`protocol/`](protocol/README.md) | Contrato FPort 3/FPort 4 entre wearable e central. |
| [`hardware/`](hardware/) | Componentes e ligações físicas. |
| [`docs/`](docs/) | Arquitetura, gateway e validação. |
| [`apresentacao/`](apresentacao/) | Apresentação do projeto e modelo de planeamento. |
| [`prototipo/`](prototipo/) | Esboço e modelos CAD do protótipo. |

## Próximos passos

1. Executar o [ensaio integrado com sensores simulados](firmware/tests/README.md#simulação-de-ponta-a-ponta) numa central de teste. Comparar o evento do Monitor Série com a TTN e o dashboard. Pedir `RESET_NORMAL` pelo dashboard e verificar a confirmação com o mesmo ID.
2. Repetir a validação com o firmware principal e os sensores físicos. Confirmar as leituras durante tráfego LoRaWAN, a recuperação após reinício e a supervisão da emergência no OLED.
3. Medir o airtime e os intervalos entre uplinks no perfil de firmware usado e registar as versões e os resultados em [`docs/validation.md`](docs/validation.md).

Não publicar chaves LoRaWAN, tokens, palavras-passe ou dados biométricos identificáveis no repositório.
