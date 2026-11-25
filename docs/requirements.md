# Requisitos

## Âmbito acordado

Um wearable monitoriza um trabalhador. Usa ADXL335 para movimento e possíveis quedas, DFRobot SEN0213 para sinal ECG analógico, NEO-M8N para posição e um botão momentâneo. No estado normal, o botão pede SOS manual, sem cancelamento; durante a janela de uma suspeita automática, pode cancelá-la para auditoria. A LILYGO LoRa V1.3 ESP32/SX1276 envia dados por LoRaWAN ao gateway SenseCAP M2 Multi-Platform. O gateway encaminha as mensagens para a TTN; a central deverá receber os dados da aplicação TTN do projeto, guardar histórico e apresentar estado e alertas. O gateway está Connected e quatro uplinks de versões anteriores chegaram à TTN; as leituras do firmware final e a entrega à central ainda não foram validadas.

Não há GSR, SpO₂ nem radar mmWave nesta versão. O Tello só entra na demonstração supervisionada se a integração tiver sido concluída e testada.

## Requisitos funcionais

| ID | Requisito | Evidência de aceitação |
| --- | --- | --- |
| R01 | No estado normal, o botão único gera um SOS sem depender das leituras dos sensores. | SOS aparece na central com hora e identificação do wearable. |
| R02 | O wearable identifica um possível impacto seguido de imobilidade. | Ensaios controlados registados em `validation.md`. |
| R03 | A suspeita automática permite iniciar a pressão antes de 7 s e manter o botão premido 2,5 s para cancelar. | Enviar uplink auditável de cancelamento sem abrir emergência ativa; SOS manual e emergência já ativada não podem ser cancelados no wearable. |
| R04 | O ECG permite estimar BPM quando o sinal tem qualidade suficiente. | Leitura válida e leitura inválida distinguíveis na central. |
| R05 | O GPS fornece posição apenas quando existe fix válido; sem fix, a posição é marcada como indisponível. | Coordenadas plausíveis e estado de validade verificados no Monitor Série e no uplink correspondente. |
| R06 | O wearable envia dados por LoRaWAN através do SenseCAP M2 e da TTN. | Join e uplink observados na TTN; mensagem recebida e descodificada pela central. |
| R07 | A central guarda histórico e apresenta estado e alertas. | Medições e eventos consultáveis no dashboard. |
| R08 | A central indica ausência de contacto e evita alertas duplicados. | Ensaios de falha e duplicação registados. |

O firmware modular em [`../firmware/src/`](../firmware/src/README.md) prevê heartbeat inicial de 30 minutos, buzzer intermitente durante a suspeita e SOS em Morse após a emergência. O buzzer silencia aos 30 s sem encerrar o incidente. Os limiares de queda e alteração cardíaca são experimentais e precisam de calibração e metas de desempenho medidas. Não apresentar as medições como diagnóstico médico.

Os intervalos de transmissão devem respeitar os limites da rede comunitária TTN descritos em [`gateway.md`](gateway.md); o firmware proposto usa uplinks não confirmados e não pede downlinks de aplicação. O dashboard e o backend já exercitam R07/R08 com eventos simulados FPort 3, mas a aceitação com hardware e TTN real permanece pendente. A central deve persistir localmente os dados de que precisa, pois o armazenamento temporário da TTN não é o histórico do projeto.
