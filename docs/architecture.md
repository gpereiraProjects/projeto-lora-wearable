# Arquitetura

## Diagrama de blocos

```mermaid
flowchart LR
    S["SEN0213 ECG · ADXL335 · NEO-M8N GPS · botões"] --> W["LILYGO LoRa V1.3 · ESP32/SX1276"]
    W -- LoRaWAN EU868 · uplink --> G["Gateway SenseCAP M2"]
    G -- Internet · Basics Station LNS --> N["TTN eu1 · servidor LoRaWAN"]
    N -- MQTT · uplink --> B["Backend: descodificação, API e histórico"]
    B --> D["Base de dados"]
    B --> U["Dashboard e alertas"]
    U -. observação humana .-> O["Operador"]
    O -. demonstração supervisionada .-> C["PC · controlo do Tello"]
    C -. percurso predefinido .-> T["DJI Tello"]
```

Existe um wearable físico. A segunda placa ESP32/LoRa é reserva; o SenseCAP M2 Multi-Platform é o gateway. O firmware final deverá decidir localmente sobre SOS e suspeitas de queda e enviar um payload compacto. A LILYGO de teste está registada na aplicação TTN `grupo4-pratica2` como `lilygo-teste`, e quatro uplinks chegaram à TTN. A entrega ao backend por MQTT, a descodificação segundo o futuro contrato em [`../protocol/README.md`](../protocol/README.md), o histórico e o dashboard ainda não foram implementados nem validados.

O diagrama do grupo prevê também downlinks LoRaWAN; o seu propósito e formato ainda não foram definidos. A demonstração com o Tello depende de observação e decisão do operador no PC, com percurso predefinido, e permanece por implementar e validar.

## Interfaces

| Fronteira | Responsabilidade |
| --- | --- |
| Sensores → firmware | Leitura, verificação de qualidade e decisão local. |
| Firmware → LoRaWAN | Envio de medições e eventos no formato acordado. |
| TTN → backend | Entrega da mensagem e metadados de receção por MQTT, após o registo do dispositivo. |
| Backend → dashboard | Estado atual, histórico e alertas. |

O formato final do payload e a revisão física da placa ainda têm de ser confirmados. Os payloads de 20 bytes do ensaio GPS/ADXL335 e de 24 bytes do ensaio conjunto não são o contrato final. O estado e a configuração reproduzível do M2 ficam em [`gateway.md`](gateway.md). A TTN permite aplicações separadas para outros grupos sem reconfigurar o gateway.
