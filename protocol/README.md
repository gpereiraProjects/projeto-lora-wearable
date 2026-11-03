# Protocolo de dados

**Estado: rascunho.** O formato definitivo tem de ser acordado pelos dois grupos antes de implementar o codificador no wearable e o descodificador no backend.

## Decisões a fechar

| Tema | A definir |
| --- | --- |
| Versão | Identificação da versão do formato no payload. |
| Identidade | Origem do identificador do wearable: metadados LoRaWAN ou payload. |
| Sequência | Tamanho e comportamento do contador de mensagens. |
| Eventos | Códigos para estado normal, SOS, queda confirmada e cancelamento. |
| Medições | Representação e unidades de BPM, GSR e pontuação de risco. |
| Validade | Como distinguir ECG inválido, sensor ausente e valor válido. |
| Hora | Hora atribuída pelo servidor de rede/central e, se aplicável, pelo wearable. |
| Codificação | Ordem dos bytes, escala, valores reservados e comprimento máximo. |

O estado de *suspeita de queda* pode ser apenas local ao wearable; decidir se também precisa de ser transmitido. GPS e SpO₂ não pertencem à versão inicial.

[`examples.json`](examples.json) fica reservado para pares de payload e JSON esperado. Até haver um formato aprovado, não contém exemplos, para evitar que dados ilustrativos sejam confundidos com a especificação.

Uma alteração de formato deve atualizar esta definição, os exemplos, o firmware e o backend em conjunto.
