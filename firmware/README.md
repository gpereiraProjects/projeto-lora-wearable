# Firmware do wearable

Esta pasta contém o código da única placa ESP32/LoRa usada no trabalhador. A segunda placa fica de reserva e pode ser usada em testes de diagnóstico.

## Funções implementadas no código, por validar na placa

- Ler ADXL335, ECG analógico DFRobot SEN0213, GPS NEO-M8N e um botão momentâneo.
- Assinalar leituras cardíacas inválidas.
- Detetar possível queda por impacto seguido de imobilidade e permitir cancelamento.
- Usar o botão único para SOS manual sem cancelamento e para cancelar uma suspeita automática antes de a emergência ser ativada; enviar o cancelamento para auditoria.
- Preparar e enviar mensagens LoRaWAN segundo [`../protocol/README.md`](../protocol/README.md).

O primeiro ensaio de rádio está em [`tests/ttn_dados_3_sensores/`](tests/ttn_dados_3_sensores/README.md). Apesar do nome da pasta, envia apenas `TEST`, sem sensores externos. É independente do firmware modular do wearable em [`src/`](src/README.md). O seu *join* foi observado, mas a receção desse uplink específico na TTN não foi confirmada.

O ensaio com GPS NEO-M8N e ADXL335 está em [`tests/gps_acelerometro_ttn/`](tests/gps_acelerometro_ttn/README.md). Quatro uplinks de versões anteriores chegaram à TTN pelo gateway SenseCAP; nenhum demonstrou fix GPS e os dados dos sensores ainda estão em validação. O sketch atual espera pelo GPS antes do primeiro envio, limita os uplinks de teste e inclui um descodificador para a consola TTN. Não inclui o SEN0213 nem os botões.

O [ensaio conjunto dos três sensores](tests/tres_sensores_ttn/README.md) integra GPS, ADXL335 e ECG analógico SEN0213 num novo sketch. Está preparado para enviar um payload de teste de 24 bytes em FPort 2 com ADC ECG, qualidade preliminar e BPM experimental. Ainda não foi compilado nem testado na LILYGO ou na TTN. O [teste isolado de ECG](tests/leitura_ecg/README.md) não usa LoRaWAN.

O dispositivo está registado na **aplicação TTN do grupo** com EU868 e OTAA. O join e os uplinks da LILYGO através do gateway foram confirmados. Os envios devem ser compactos e respeitar os limites da rede comunitária descritos em [`../docs/gateway.md`](../docs/gateway.md). Uma transmissão LoRa ponto a ponto não funciona como *uplink* LoRaWAN.

O [firmware modular do wearable](src/README.md) implementa a lógica final proposta em FPort 3, incluindo tarefas FreeRTOS, buzzer e botão. **Ainda não foi compilado nem ensaiado fisicamente**; os quatro uplinks confirmados pertencem apenas a sketches anteriores. O formatter TTN novo tem um teste local sintético. O backend modela e simula os eventos FPort 3, mas ainda não recebe este formato da TTN.

Os ensaios de firmware ficam em [`tests/`](tests/). O descodificador do ensaio conjunto tem um teste local em [`tests/tres_sensores_ttn/test_formatter.js`](tests/tres_sensores_ttn/test_formatter.js).

O [ensaio FPort 3 com dados fictícios](tests/uplink_simulado_fport3/README.md) prepara quatro uplinks limitados por arranque para verificar LILYGO → SenseCAP → TTN antes da integração com o dashboard. Não lê sensores e ainda não tem resultado observado na placa ou na TTN.
