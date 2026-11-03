# Requisitos

## Âmbito acordado

Um wearable monitoriza um trabalhador. Usa MPU6050 para movimento e possíveis quedas, AD8232 para sinal cardíaco, GSR para condutância da pele, botões para SOS e cancelamento, e LoRaWAN para enviar dados ao gateway SenseCAP. A central guarda histórico e apresenta estado e alertas.

Não há GPS nem SpO₂ nesta versão. O radar mmWave não é usado. O Tello só entra na demonstração se a integração tiver sido concluída e testada.

## Requisitos funcionais

| ID | Requisito | Evidência de aceitação |
| --- | --- | --- |
| R01 | O botão SOS gera um alerta sem depender das leituras dos sensores. | SOS aparece na central com hora e identificação do wearable. |
| R02 | O wearable identifica um possível impacto seguido de imobilidade. | Ensaios controlados registados em `validation.md`. |
| R03 | O trabalhador pode cancelar uma suspeita de queda durante a janela definida pelo grupo. | Cancelamento não aparece como queda confirmada. |
| R04 | O ECG permite estimar BPM quando o sinal tem qualidade suficiente. | Leitura válida e leitura inválida distinguíveis na central. |
| R05 | O GSR é registado como condutância/variação relativa, sem diagnóstico de stress. | Valor e contexto apresentados corretamente. |
| R06 | O wearable envia dados pela rede LoRaWAN do SenseCAP. | Mensagem recebida e descodificada pela central. |
| R07 | A central guarda histórico e apresenta estado e alertas. | Medições e eventos consultáveis no dashboard. |
| R08 | A central indica ausência de contacto e evita alertas duplicados. | Ensaios de falha e duplicação registados. |

Definir na fase de design os limiares, intervalos, janela de cancelamento e metas quantitativas de desempenho. Não apresentar as medições como diagnóstico médico.
