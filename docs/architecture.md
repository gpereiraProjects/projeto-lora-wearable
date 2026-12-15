# Arquitetura

```mermaid
flowchart TD
    S["ECG SEN0213 · ADXL335 · GPS NEO-M8N · botão"] --> W["Wearable ESP32/SX1276 · OLED e TMB12A05 (GPIO23)"]
    W <-->|"LoRaWAN EU868 · FPort 3 e FPort 4"| G["Gateway SenseCAP M2"]
    G <-->|"LoRa Basics Station · LNS"| N["The Things Stack · eu1"]
    N -->|"Uplinks por MQTT/TLS"| B["Backend Node.js"]
    B -->|"Fila de downlinks por HTTPS"| N
    B --> P["Memória ou PostgreSQL"]
    B <-->|"API HTTP · WebSocket"| U["Dashboard · operador e técnico"]
```

O [firmware modular](../firmware/wearable/README.md) lê os sensores e decide localmente se inicia uma suspeita ou um SOS. A queda usa V2.1a ativo: 18 features, 60 árvores, janela 200/passo 25, pico >=2 g no índice 55–140, limiar 0,50 e duas janelas consecutivas; a heurística é fallback quando o ML está indisponível, inválido ou expirado. O trace está desativado. O OLED e o buzzer apresentam o estado local mesmo que a central esteja temporariamente indisponível. O gateway encaminha as mensagens LoRaWAN para a TTN. A central mantém uma ligação de saída MQTT com TLS, associa os uplinks ao dispositivo pelo DevEUI e publica o estado para o dashboard. [Contrato FPort 3/FPort 4](../protocol/README.md)

Em estado normal, o wearable opera em Classe A. A sonda de arranque, os alarmes, o SOS e a confirmação tipo 5 pedem ACK da rede. Os heartbeats periódicos e os cancelamentos são não confirmados. Em emergência, o wearable passa a Classe C para receber `RESET_NORMAL`. O dashboard distingue a aceitação do pedido na fila TTN da confirmação tipo 5 emitida pelo wearable. O operador encerra o incidente numa ação separada. [Guia do downlink](../central/backend/TTN_DOWNLINK.md)

## Interfaces

| Fronteira | Responsabilidade |
| --- | --- |
| Sensores e periféricos ↔ firmware | Leitura, verificação de qualidade, decisão local e apresentação no OLED e no avisador eletromagnético ativo TMB12A05 (GPIO23). |
| Firmware ↔ LoRaWAN | OTAA em EU868. Telemetria e eventos FPort 3 de 24 bytes. Reposição FPort 4. |
| TTN → backend | Envelope MQTT com payload, identidade e metadados de receção. |
| Backend → TTN | Enfileiramento HTTPS de `RESET_NORMAL` para o ID TTN do wearable. |
| Backend ↔ dashboard | Trabalhos e ações do técnico. Estado, histórico, incidentes e simulação para o operador. |

O backend identifica a placa pelo DevEUI. Para associar wearables a **sessões de trabalho**, reúne os candidatos próximos com heartbeats elegíveis, maximiza o número de associações e minimiza a soma das distâncias arredondadas ao metro. Em caso de empate, o operador confirma as associações ambíguas. Um trabalho pode começar sem wearable e gerar um alerta de prazo enquanto aguarda associação. [Regras de trabalho e associação](../central/backend/README.md#trabalhos-dos-técnicos)

O técnico guarda uma ação local quando a comunicação falha e reconcilia a versão remota antes de reaplicar; isto não substitui a persistência da API. O operador filtra os dados por **Real**, **Simulação** ou **Ambos**. Os filtros controlam a vista. O backend recebe uplinks TTN quando o MQTT está configurado, e gera os eventos fictícios do ensaio empresarial quando a simulação está ativa. Os trabalhos, dispositivos e contas persistem em PostgreSQL. O modo `-Demo` usa memória. [Percursos do dashboard](../central/frontend/README.md)

O ensaio de rádio de 24 de novembro confirmou o percurso entre a LILYGO e a TTN nas duas direções. A equipa já reportou receção de dados na central. O pedido no dashboard, o enfileiramento HTTPS e o tratamento do tipo 5 estão implementados e cobertos por testes de contrato/API. O grupo confirmou a validação funcional/física do percurso integrado LoRaWAN/TTN, incluindo uplink com fix GPS e reposição completa pelo dashboard, com retorno da confirmação do wearable. [Resultados de validação](validation.md)

O apoio por drone integra o dashboard e usa transportes independentes da comunicação LoRaWAN. [Runbook do drone](../central/RUNBOOK-DRONE.md)

| Percurso | Transporte |
| --- | --- |
| GPS do RoboMaster TT | O ESP32 envia posições HTTPS autenticadas ao proxy na porta TCP 3443. O proxy encaminha para a API local em `http://127.0.0.1:3001`. |
| SDK e estado do Tello | O gateway serializa os comandos SDK em UDP 8889. No modo direto, recebe estado em UDP 8890 na interface selecionada. O modo router usa a ponte autenticada do ESP32. O voo está desativado por omissão. |
| Vídeo do Tello | O Tello envia vídeo em UDP 11111. O FFmpeg descodifica-o e o backend serve MJPEG ao dashboard autenticado. |
| ArduPilot SITL | O adaptador isolado usa MAVLink em loopback e tem execução opcional. [Execução SITL](../central/backend/docs/sitl-execution.md) |
