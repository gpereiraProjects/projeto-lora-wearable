# Requisitos

## Âmbito acordado

Um wearable monitoriza um trabalhador. Usa ADXL335 para movimento e possíveis quedas, DFRobot SEN0213 para sinal ECG analógico, NEO-M8N para posição e botões SOS/«Estou bem». A LILYGO LoRa V1.3 ESP32/SX1276 envia dados por LoRaWAN ao gateway SenseCAP M2 Multi-Platform. O gateway encaminha as mensagens para a TTN; a central deverá receber os dados da aplicação TTN do projeto, guardar histórico e apresentar estado e alertas. O gateway está Connected e quatro uplinks chegaram à TTN; as leituras dos sensores e a entrega à central ainda não foram validadas.

Não há GSR, SpO₂ nem radar mmWave nesta versão. O Tello só entra na demonstração supervisionada se a integração tiver sido concluída e testada.

## Requisitos funcionais

| ID | Requisito | Evidência de aceitação |
| --- | --- | --- |
| R01 | O botão SOS gera um alerta sem depender das leituras dos sensores. | SOS aparece na central com hora e identificação do wearable. |
| R02 | O wearable identifica um possível impacto seguido de imobilidade. | Ensaios controlados registados em `validation.md`. |
| R03 | O trabalhador pode cancelar uma suspeita de queda durante a janela definida pelo grupo. | Cancelamento não aparece como queda confirmada. |
| R04 | O ECG permite estimar BPM quando o sinal tem qualidade suficiente. | Leitura válida e leitura inválida distinguíveis na central. |
| R05 | O GPS fornece posição apenas quando existe fix válido; sem fix, a posição é marcada como indisponível. | Coordenadas plausíveis e estado de validade verificados no Monitor Série e no uplink correspondente. |
| R06 | O wearable envia dados por LoRaWAN através do SenseCAP M2 e da TTN. | Join e uplink observados na TTN; mensagem recebida e descodificada pela central. |
| R07 | A central guarda histórico e apresenta estado e alertas. | Medições e eventos consultáveis no dashboard. |
| R08 | A central indica ausência de contacto e evita alertas duplicados. | Ensaios de falha e duplicação registados. |

Definir na fase de design os limiares, intervalos, janela de cancelamento e metas quantitativas de desempenho. Não apresentar as medições como diagnóstico médico.

Os intervalos de transmissão e o uso de downlinks devem respeitar os limites da rede comunitária TTN descritos em [`gateway.md`](gateway.md). A central deve persistir localmente os dados de que precisa, pois o armazenamento temporário da TTN não é o histórico do projeto.
