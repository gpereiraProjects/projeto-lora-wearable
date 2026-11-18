# Protocolo do wearable

**Estado: implementado no firmware, ainda sem compilação nem ensaio físico.** O backend já valida o modelo de eventos e o simulador usa este contrato; ainda faltam a conversão do envelope TTN e a integração MQTT. O formato é específico do firmware final em [`firmware/src/`](../firmware/src/README.md), distinto dos ensaios anteriores.

## Transporte e eventos

EU868, OTAA, aplicação TTN `grupo4-pratica2`, dispositivo `lilygo-teste`, FPort **3**, 24 bytes, uplinks **não confirmados**. O firmware atribui prioridade **emergência > cancelamento > heartbeat**. A TTN fornece a identidade do dispositivo no envelope; o payload não inclui DevEUI. O backend deve associar o evento a essa identidade autenticada e deduplicar por `(dispositivo, event_id, event_type)`.

| Tipo | Código | Significado |
| --- | ---: | --- |
| SOS manual | 1 | Pressão no estado normal; envio imediato, sem cancelamento. |
| Emergência automática | 2 | Suspeita de queda e/ou alteração cardíaca não cancelada na janela local. |
| Suspeita cancelada | 3 | Pressão prolongada durante a janela local; guardar na auditoria sem abrir emergência ativa. |
| Heartbeat | 4 | Estado periódico, inicialmente de 30 em 30 minutos. |

O identificador é um contador de 32 bits guardado na NVS antes de cada nova emergência/suspeita. O cancelamento usa o identificador da suspeita correspondente. O heartbeat usa identificador zero. Se a NVS da aplicação falhar, o firmware usa um identificador aleatório e regista a falha no Monitor Série; a persistência e a deduplicação precisam de ensaio em reinícios. Os nonces OTAA são guardados separadamente na NVS.

## Bytes no FPort 3

Todos os inteiros com mais de um byte são **big-endian**. O [formatter TTN](../firmware/src/js/ttn_payload_formatter.js) implementa esta tabela.

| Byte(s) | Campo | Interpretação |
| --- | --- | --- |
| 0 | Versão | `1` |
| 1 | Tipo | 1 a 4, conforme a tabela anterior |
| 2 | Causa | Bit 0: queda; bit 1: alteração cardíaca experimental. Ambos a zero em SOS manual/heartbeat. |
| 3 | Validade | Bit 0: GPS com fix recente; bit 1: BPM válido; bit 2: hora UTC do GPS válida. |
| 4–7 | `event_id` | Contador sem sinal; zero no heartbeat. |
| 8–11 | `event_time_utc` | Segundos Unix UTC na criação do evento se a hora GPS for válida; zero caso contrário. Para cancelamento, é a hora do cancelamento. |
| 12–15 | Latitude | Graus × 1 000 000, com sinal; zero sem fix. |
| 16–19 | Longitude | Graus × 1 000 000, com sinal; zero sem fix. |
| 20 | BPM médio | Média de estimativas válidas desde o último envio aceite localmente pelo rádio; zero se inválido. O cancelamento não a reinicia. |
| 21 | BPM de referência | Referência experimental; zero se inválido. |
| 22 | Idade da posição | Segundos desde o último fix, saturados em 255; 255 sem fix. |
| 23 | Tempo até cancelar | Segundos desde a deteção da suspeita, arredondados; zero nos restantes tipos. |

`received_at` da TTN deve ser guardado pelo backend como **hora de receção**, separada da hora do evento. A hora do GPS pode faltar; nunca inferir que as coordenadas zero são uma posição válida quando o bit de GPS está desligado. O tipo 3 é uma ocorrência auditável, não uma confirmação de que a central recebeu antes uma emergência. O firmware não espera confirmação de aplicação nem gera mensagens de resposta.

## Estado de validação

O formatter passou num teste local com payloads sintéticos (`node firmware/src/js/test_formatter.js`). Isto **não comprova** que o firmware compilou, que os sensores funcionam ou que o uplink chega à TTN ou ao dashboard. Antes de instalar o formatter na TTN ou adaptar o backend, validar bytes, tempos e campos num ensaio conjunto na placa. Os formatos dos [ensaios GPS/ADXL335](../firmware/tests/gps_acelerometro_ttn/README.md) e [GPS/ADXL335/SEN0213](../firmware/tests/tres_sensores_ttn/README.md) continuam separados nas portas 1 e 2.

[`examples.json`](examples.json) continua sem payloads observados; adicionar pares de bytes e descodificação apenas após validar um uplink real desta versão.

O [ensaio FPort 3 com valores fictícios](../firmware/tests/uplink_simulado_fport3/README.md) permite comparar bytes enviados pela LILYGO com os recebidos na TTN. Os seus eventos são artificiais, não validam sensores e não devem ser colocados em `examples.json` como medições reais.
