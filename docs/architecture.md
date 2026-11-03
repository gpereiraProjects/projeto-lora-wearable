# Arquitetura

## Diagrama de blocos

```mermaid
flowchart LR
    S["MPU6050 · AD8232 · GSR · botões"] --> W["ESP32/LoRa no wearable"]
    W -- LoRaWAN --> G["Gateway SenseCAP"]
    G --> N["Servidor de rede LoRaWAN"]
    N --> B["Backend: descodificação, API e histórico"]
    B --> D["Base de dados"]
    B --> U["Dashboard e alertas"]
    U -. demonstração supervisionada .-> T["Tello opcional"]
```

Existe um wearable físico. A segunda placa ESP32/LoRa é reserva; o SenseCAP é o gateway. O firmware toma decisões locais sobre SOS e queda e envia um payload compacto. O servidor de rede entrega a mensagem ao backend; o backend descodifica-a de acordo com [`../protocol/README.md`](../protocol/README.md), regista-a e disponibiliza-a ao dashboard.

## Interfaces

| Fronteira | Responsabilidade |
| --- | --- |
| Sensores → firmware | Leitura, verificação de qualidade e decisão local. |
| Firmware → LoRaWAN | Envio de medições e eventos no formato acordado. |
| Servidor de rede → backend | Entrega da mensagem e metadados de receção. |
| Backend → dashboard | Estado atual, histórico e alertas. |

O modelo exato do gateway, o servidor de rede e o formato final do payload ainda têm de ser confirmados. A configuração reproduzível do gateway ficará em [`gateway.md`](gateway.md).
