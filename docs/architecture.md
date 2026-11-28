# Arquitetura

```mermaid
flowchart TD
    S["ECG SEN0213 · ADXL335 · GPS NEO-M8N · botão"] --> W["Wearable ESP32/SX1276 · OLED e buzzer"]
    W <-->|"LoRaWAN EU868 · FPort 3 e FPort 4"| G["Gateway SenseCAP M2"]
    G <-->|"LoRa Basics Station · LNS"| N["The Things Stack · eu1"]
    N -->|"Uplinks por MQTT/TLS"| B["Backend Node.js"]
    B -->|"Fila de downlinks por HTTPS"| N
    B --> P["Memória ou PostgreSQL"]
    B <-->|"API HTTP · WebSocket"| U["Dashboard · operador e técnico"]
```

O [firmware modular](../firmware/wearable/README.md) lê os sensores e decide localmente se inicia uma suspeita ou um SOS. O OLED e o buzzer apresentam o estado local mesmo que a central esteja temporariamente indisponível. O gateway encaminha as mensagens LoRaWAN para a TTN. A central mantém uma ligação de saída MQTT com TLS, associa os uplinks ao dispositivo pelo DevEUI e publica o estado para o dashboard. [Contrato FPort 3/FPort 4](../protocol/README.md)

Em estado normal, o wearable opera em Classe A. A sonda de arranque usa um uplink confirmado para verificar a receção do ACK da rede. Os uplinks regulares são não confirmados. Em emergência, o wearable passa a Classe C para receber `RESET_NORMAL`. O dashboard distingue a aceitação do pedido na fila TTN da confirmação tipo 5 emitida pelo wearable. O operador encerra o incidente numa ação separada. [Guia do downlink](../central/backend/TTN_DOWNLINK.md)

## Interfaces

| Fronteira | Responsabilidade |
| --- | --- |
| Sensores e periféricos ↔ firmware | Leitura, verificação de qualidade, decisão local e apresentação no OLED e no buzzer. |
| Firmware ↔ LoRaWAN | OTAA em EU868. Telemetria e eventos FPort 3 de 24 bytes. Reposição FPort 4. |
| TTN → backend | Envelope MQTT com payload, identidade e metadados de receção. |
| Backend → TTN | Enfileiramento HTTPS de `RESET_NORMAL` para o ID TTN do wearable. |
| Backend ↔ dashboard | Trabalhos e ações do técnico. Estado, histórico, incidentes e simulação para o operador. |

O backend identifica a placa pelo DevEUI e associa o wearable a uma **sessão de trabalho** pela proximidade da posição de um heartbeat recente ao ponto marcado pelo técnico. São associações diferentes. Um trabalho pode começar sem wearable e gerar um alerta de prazo enquanto aguarda associação. [Regras de trabalho e associação](../central/backend/README.md#trabalhos-dos-técnicos)

O operador filtra os dados por **Real**, **Simulação** ou **Ambos**. Os filtros controlam a vista. O backend recebe uplinks TTN quando o MQTT está configurado, e gera os eventos fictícios do ensaio empresarial quando a simulação está ativa. Os trabalhos, dispositivos e contas persistem em PostgreSQL. O modo `-Demo` usa memória. [Percursos do dashboard](../central/frontend/README.md)

O ensaio de rádio de 24 de novembro confirmou o percurso entre a LILYGO e a TTN nas duas direções. A equipa já reportou receção de dados na central. Falta demonstrar o percurso completo de reposição com o ID correspondente no Monitor Série, TTN e dashboard. [Resultados de validação](validation.md)

O apoio por drone é experimental. A [execução SITL](../central/backend/docs/sitl-execution.md), a [telemetria GPS do RoboMaster TT](../central/backend/docs/esp32-tt-gps.md) e o [diagnóstico do Tello no solo](../central/backend/docs/tello-ground-test.md) são percursos independentes da comunicação LoRaWAN.
