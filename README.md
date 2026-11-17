# LoRa Guardian

Protótipo académico de monitorização de um trabalhador isolado. O wearable usa uma LILYGO LoRa V1.3 (ESP32/SX1276), um ECG analógico DFRobot SEN0213, um acelerómetro ADXL335, um GPS NEO-M8N e um botão para SOS ou resposta a uma emergência, conforme o estado. O firmware deverá reconhecer situações que exigem atenção e enviar eventos por LoRaWAN. Um gateway SenseCAP encaminha as mensagens para uma central que guarda o histórico e mostra alertas.

## Estado do projeto

Está previsto **um wearable**; a segunda placa ESP32/LoRa fica de reserva. Há ensaios de comunicação e firmware de teste para GPS/ADXL335, além de um [ensaio conjunto GPS/ADXL335/SEN0213](firmware/tests/tres_sensores_ttn/README.md) ainda sem teste na placa. O [firmware modular final](firmware/src/README.md) inclui o botão único, buzzer, sensores, estados e uplinks FPort 3; **ainda não foi compilado nem testado na placa**.

O gateway foi identificado como **SenseCAP M2 Multi-Platform** e configurado para a **The Things Network (TTN)**. Segundo a verificação feita na consola TTN, o gateway já aparece como **Connected**. Quatro uplinks da LILYGO chegaram à TTN, mas a entrega à central e as medições dos sensores ainda não foram validadas. Os detalhes estão em [`docs/validation.md`](docs/validation.md) e [`docs/gateway.md`](docs/gateway.md).

O GPS faz parte do plano, embora nenhum dos quatro uplinks tenha demonstrado um fix. Não estão previstos GSR, oxímetro ou radar mmWave. O Tello está previsto apenas para uma demonstração supervisionada, se a integração for concluída e validada. Há também experiências separadas com [ArduPilot SITL](central/backend/docs/sitl-execution.md) e com [GPS de um RoboMaster TT por HTTPS](central/backend/docs/esp32-tt-https.md); nenhuma delas valida voo do Tello nem o wearable final.

## Iniciar o dashboard

No PowerShell, a partir desta pasta, executar `./central/iniciar-dashboard.ps1`. O script verifica Node.js e as dependências, inicia backend e dashboard em modo de demonstração, e abre `http://127.0.0.1:5173/`. Mantém o terminal aberto; `Ctrl+C` para os dois processos. O modo de demonstração guarda dados apenas em memória. A ligação real à TTN ainda não está implementada.

## Organização

| Local | Conteúdo |
| --- | --- |
| [`firmware/`](firmware/) | Código e instruções do wearable. |
| [`central/`](central/) | Backend e dashboard. |
| [`protocol/`](protocol/) | Contrato dos dados trocados entre wearable e central. |
| [`prototipo/`](prototipo/) | Material relacionado ao prototipo. |
| [`hardware/`](hardware/) | Componentes e ligações físicas. |
| [`docs/`](docs/) | Requisitos, arquitetura, gateway e validação. |

## Próximos passos

1. Confirmar a revisão física da LILYGO e as ligações e alimentação dos três sensores e do botão.
2. Compilar o firmware em [`firmware/src/`](firmware/src/README.md) e verificar a pinagem e alimentação na placa antes de ligar os sensores.
3. Validar sensores, botão, buzzer, fix GPS, uplinks FPort 3 e DevNonce após reinício conforme [`docs/validation.md`](docs/validation.md).
4. Integrar e testar o descodificador FPort 3 e a receção MQTT no backend da central.
5. Integrar wearable, gateway, TTN e central; registar os resultados em [`docs/validation.md`](docs/validation.md).

Não publicar chaves LoRaWAN, palavras-passe ou dados biométricos identificáveis no repositório.
