# LoRa Guardian

Protótipo académico de monitorização de um trabalhador isolado. Um wearable com ESP32, MPU6050, AD8232 e GSR deteta possíveis quedas, permite pedir ajuda por SOS e envia eventos por LoRaWAN. Um gateway SenseCAP encaminha as mensagens para uma central que guarda o histórico e mostra alertas.

## Estado do projeto

Esta é a estrutura inicial do repositório. O firmware, a central e os ensaios ainda serão implementados. Está previsto **um wearable**; a segunda placa ESP32/LoRa fica de reserva.

Esta versão não mede SpO₂ nem localização GPS. O radar mmWave não faz parte do protótipo. O Tello está disponível para uma demonstração supervisionada, se a integração for concluída e validada.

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

1. Confirmar os modelos exatos dos módulos e do gateway SenseCAP.
2. Fechar o formato do pacote LoRaWAN em [`protocol/README.md`](protocol/README.md).
3. Implementar e testar separadamente os sensores e a receção de mensagens.
4. Integrar wearable, gateway e central; registar os resultados em [`docs/validation.md`](docs/validation.md).

Não publicar chaves LoRaWAN, palavras-passe ou dados biométricos identificáveis no repositório.
