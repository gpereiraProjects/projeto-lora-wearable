# ESP32 RoboMaster TT + NEO-M8N — Fase 1

Telemetria GPS e heartbeat a cada 2 s para a central existente. UART2 RX no **GPIO26**, ESP32 Arduino core **2.0.17**, RMTT_Libs e TinyGPSPlus. Sem comandos de voo.

Seguir [configuração, contrato e ensaios](../../central/backend/docs/esp32-tt-gps.md), incluindo geração do token com `npm run device:tt:provision` na pasta `central/backend`.

Não inicializar I²C, matriz, ToF ou `Drone`: GPIO26 fica reservado ao GPS. O `guardian_tt_config.h` privado é ignorado pelo Git; `config.example.h` permite compilar sem segredos, mas o dispositivo não arranca a ingestão enquanto não for configurado.

## Configuração HTTPS deste TT

Este módulo foi identificado com flash de **2 MB**. Usar o perfil de `sketch.yaml` (`FlashSize=2M,PartitionScheme=minimal`) com o core **2.0.17**. A [última configuração de rede registada](../../central/backend/docs/esp32-tt-https.md#última-configuração-registada) usa HTTPS e PostgreSQL. Nesse ensaio, a central recebeu amostras e o GPS do TT continuava sem fix.
