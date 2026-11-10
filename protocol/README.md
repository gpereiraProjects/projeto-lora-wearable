# Protocolo de dados

**Estado: rascunho.** O formato definitivo tem de ser acordado pelos dois grupos antes de implementar o codificador no wearable e o descodificador no backend.

O transporte previsto já foi escolhido: o wearable envia *uplinks* LoRaWAN EU868 através do SenseCAP M2 Multi-Platform para a aplicação deste projeto na TTN (`eu1`), e o backend receberá os eventos dessa aplicação por MQTT. O gateway encontra-se Connected e quatro uplinks de ensaio da LILYGO chegaram à TTN; o dispositivo final e a integração MQTT ainda não foram testados. O tópico MQTT é criado pela TTN com os identificadores da aplicação e do dispositivo; não é incluído nos bytes de rádio do wearable.

## Decisões a fechar

| Tema | A definir |
| --- | --- |
| Versão | Identificação da versão do formato no payload. |
| Identidade | A TTN fornece a identidade do dispositivo nos metadados; decidir se o payload também precisa de um identificador próprio. |
| Sequência | Tamanho e comportamento do contador de mensagens. |
| Eventos | Códigos para estado normal, SOS, queda confirmada e cancelamento. |
| Medições | Representação e unidades de BPM derivado do SEN0213, movimento do ADXL335, posição do NEO-M8N e pontuação de risco, se usada. |
| Validade | Como distinguir ECG inválido, sensor ausente e valor válido. |
| Hora | Hora atribuída pela TTN/central e, se aplicável, pelo wearable. |
| Codificação | Ordem dos bytes, escala, valores reservados e comprimento máximo. |

O estado de *suspeita de queda* pode ser apenas local ao wearable; decidir se também precisa de ser transmitido. A posição GPS deve ter um indicador explícito de validade. SpO₂ e GSR não pertencem a esta seleção.

O payload de 20 bytes do [ensaio GPS/ADXL335](../firmware/tests/gps_acelerometro_ttn/README.md) é temporário e não inclui ECG nem botões. Não o tratar como contrato final do wearable.

O [ensaio conjunto GPS/ADXL335/SEN0213](../firmware/tests/tres_sensores_ttn/README.md) prevê 24 bytes em FPort 2, incluindo amostra ADC ECG, qualidade preliminar e BPM experimental. Também é um formato temporário; nenhum destes campos foi validado na placa nesta versão.

[`examples.json`](examples.json) fica reservado para pares de payload e JSON esperado. Até haver um formato aprovado, não contém exemplos, para evitar que dados ilustrativos sejam confundidos com a especificação.

Uma alteração de formato deve atualizar esta definição, os exemplos, o firmware e o backend em conjunto.
