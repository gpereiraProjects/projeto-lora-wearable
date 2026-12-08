# Modelo de queda recebido — cópia de referência para o wearable

Estes headers foram copiados **sem alterações** da versão canónica auditada em 8 de dezembro de 2026:

| Header | Origem, relativa à raiz do repositório | SHA-256 |
| --- | --- | --- |
| `fall_features.h` | `firmware/FallDetectionModel/FallDetectionModel/fall_features.h` | `d2624103ad83f2fd4eb0974ae40f4795d9c810c1f3f87c6fa8e81a5f617c23a3` |
| `fall_model.h` | `firmware/FallDetectionModel/FallDetectionModel/esp32_fall_detector/fall_model.h` | `419113a67080903c0c6842c1608cc3fbb27edc1b96ef7fa4c2fc9a532cccd00c` |

Contrato: 100 Hz, 200 amostras X/Y/Z em g, incluindo gravidade, 19 features na ordem original, 60 árvores e limiar 0,8 com pico mínimo de 2g. Não se aplica clipping, rotação de eixos ou remoção de gravidade. O dataset recebido não permite confirmar a orientação/fixação física; essa validação fica pendente na montagem final.

Só `fall_classifier_engine.cpp` inclui estes headers, dentro de um namespace. As macros `FS`, `WIN`, `N_FEATURES`, `N_TREES` e `FALL_PEAK_G` não escapam dessa unidade. O módulo RTOS não depende de OLED, rede ou aquisição ADC.

Para atualizar após novo treino, substituir o header exportado, rever o contrato/metadados e executar os testes golden Python/C++ e o build ESP32. O `static_assert` exige 60 árvores e 19 features; uma mudança de contrato exige atualização explícita do motor/testes. Não editar manualmente nós/thresholds. A pasta original recebida permanece intacta.

O modo predefinido é sombra (`GUARDIAN_FALL_ML_MODE=1`). O modelo recebido tem limitações de dados documentadas em `docs/audits/fall-model-2026-12-08/RELATORIO.md`; compilar não valida a eficácia do detetor em utilização real.
