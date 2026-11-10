# LoRa Guardian

Protótipo académico de monitorização de um trabalhador isolado. O wearable usa uma LILYGO LoRa V1.3 (ESP32/SX1276), um ECG analógico DFRobot SEN0213, um acelerómetro ADXL335, um GPS NEO-M8N e botões SOS/«Estou bem». O firmware deverá reconhecer situações que exigem atenção e enviar eventos por LoRaWAN. Um gateway SenseCAP encaminha as mensagens para uma central que guarda o histórico e mostra alertas.

## Estado do projeto

Está previsto **um wearable**; a segunda placa ESP32/LoRa fica de reserva. Há ensaios de comunicação e firmware de teste para GPS/ADXL335, além de um [ensaio conjunto GPS/ADXL335/SEN0213](firmware/tests/tres_sensores_ttn/README.md) ainda sem teste na placa. A integração dos botões e da central continua por implementar e validar.

O gateway foi identificado como **SenseCAP M2 Multi-Platform** e configurado para a **The Things Network (TTN)**. Segundo a verificação feita na consola TTN, o gateway já aparece como **Connected**. Quatro uplinks da LILYGO chegaram à TTN, mas a entrega à central e as medições dos sensores ainda não foram validadas. Os detalhes estão em [`docs/validation.md`](docs/validation.md) e [`docs/gateway.md`](docs/gateway.md).

O GPS faz parte do plano, embora nenhum dos quatro uplinks tenha demonstrado um fix. Não estão previstos GSR, oxímetro ou radar mmWave. O Tello está previsto apenas para uma demonstração supervisionada, se a integração for concluída e validada.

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

1. Confirmar a revisão física da LILYGO e as ligações e alimentação dos três sensores e dos botões.
2. Fechar o formato do pacote LoRaWAN em [`protocol/README.md`](protocol/README.md).
3. Preparar e compilar o ensaio conjunto dos três sensores, testar na placa e validar um uplink na TTN, incluindo fix GPS e nonces após reinício.
4. Implementar e testar separadamente os sensores e a receção de mensagens pela central.
5. Integrar wearable, gateway, TTN e central; registar os resultados em [`docs/validation.md`](docs/validation.md).

Não publicar chaves LoRaWAN, palavras-passe ou dados biométricos identificáveis no repositório.
