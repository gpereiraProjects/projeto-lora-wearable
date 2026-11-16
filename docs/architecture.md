# Arquitetura

## Diagrama de blocos

```mermaid
flowchart LR
    S["SEN0213 ECG · ADXL335 · NEO-M8N GPS · botão único"] --> W["LILYGO LoRa V1.3 · ESP32/SX1276"]
    W -- LoRaWAN EU868 · uplink --> G["Gateway SenseCAP M2"]
    G -- Internet · Basics Station LNS --> N["TTN eu1 · servidor LoRaWAN"]
    N -- MQTT · uplink --> B["Backend: descodificação, API e histórico"]
    B --> D["Base de dados"]
    B --> U["Dashboard e alertas"]
    U -. observação humana .-> O["Operador"]
    O -. demonstração supervisionada .-> C["PC · controlo do Tello"]
    C -. percurso predefinido .-> T["DJI Tello"]
```

Existe um wearable físico. A segunda placa ESP32/LoRa é reserva; o SenseCAP M2 Multi-Platform é o gateway. O [firmware modular](../firmware/src/README.md) decide localmente sobre SOS e suspeitas automáticas e prepara um payload compacto FPort 3 segundo [`../protocol/README.md`](../protocol/README.md). Ainda não foi compilado nem testado na LILYGO. A LILYGO de teste está registada na aplicação TTN `grupo4-pratica2` como `lilygo-teste`, e quatro uplinks **de versões anteriores** chegaram à TTN. A entrega do novo formato ao backend por MQTT e a apresentação no dashboard ainda não foram implementadas nem validadas.

O firmware usa uplinks não confirmados e não pede respostas de receção. O diagrama original do grupo previa downlinks, mas nenhum é necessário para esta lógica de alerta. A demonstração com o Tello depende de observação e decisão do operador no PC, com percurso predefinido, e permanece por implementar e validar.

## Interfaces

| Fronteira | Responsabilidade |
| --- | --- |
| Sensores → firmware | Leitura, verificação de qualidade e decisão local. |
| Firmware → LoRaWAN | Envio de medições e eventos no formato acordado. |
| TTN → backend | Entrega da mensagem e metadados de receção por MQTT, após o registo do dispositivo. |
| Backend → dashboard | Estado atual, histórico e alertas. |

O contrato FPort 3 está escrito, mas ainda precisa de validação na placa e adaptação do backend; a revisão física da LILYGO também precisa de confirmação. Os payloads de 20 bytes do ensaio GPS/ADXL335 e de 24 bytes do ensaio conjunto não são o contrato final. O estado e a configuração reproduzível do M2 ficam em [`gateway.md`](gateway.md). A TTN permite aplicações separadas para outros grupos sem reconfigurar o gateway.
