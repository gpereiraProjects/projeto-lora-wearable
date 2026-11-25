# Protocolo do wearable

**Estado: payload FPort 3 v1 implementado no firmware; o backend já descodifica uplinks TTN autenticados. Compilação e ensaio físico deste fluxo ainda pendentes.** O comando remoto `RESET_NORMAL` é enviado em FPort 4 e a confirmação regressa como evento FPort 3 tipo 5.

## O que é o FPort?

O **FPort** (*frame port*) é um campo de cada mensagem de aplicação LoRaWAN que indica como interpretar o respetivo payload. O FPort 0 é reservado a mensagens de MAC; os FPorts 1–255 transportam dados da aplicação. Não é uma porta TCP/UDP, nem o número de um pino ou canal de rádio. Neste projeto, FPort 3 identifica telemetria/eventos enviados pelo wearable e FPort 4 identifica o comando de aplicação `RESET_NORMAL`. Consulte a [documentação da The Things Stack](https://www.thethingsindustries.com/docs/hardware/devices/adding-devices/manual/).

## Transporte e eventos

EU868, OTAA, aplicação TTN `grupo4-pratica2`, dispositivo `lilygo-teste`, uplinks FPort 3 com 24 bytes e não confirmados. O downlink `RESET_NORMAL` usa FPort 4 e também é não confirmado; o wearable confirma a execução com um uplink tipo 5 associado ao ID da emergência. Prioridade de fila: emergência > confirmação RESET_NORMAL > cancelamento > heartbeat. A TTN fornece a identidade do dispositivo no envelope; o payload não inclui DevEUI. O backend deduplica por `(dispositivo, event_id, event_type)`.

| Tipo | Código | Significado |
| --- | ---: | --- |
| SOS manual | 1 | Ativado por três cliques consecutivos; disponível no estado normal. |
| Emergência automática | 2 | Suspeita de queda e/ou alteração cardíaca não cancelada na janela local. |
| Suspeita cancelada | 3 | Pressão prolongada durante a janela local; guardar na auditoria sem abrir emergência ativa. |
| Heartbeat | 4 | Estado periódico, inicialmente de 30 em 30 minutos; não é enviado durante emergência. |
| Confirmação RESET_NORMAL | 5 | Confirmação explícita do comando recebido; usa o ID da emergência que foi reposta. |

O identificador é um contador de 32 bits guardado na NVS antes de cada nova emergência/suspeita. O cancelamento usa o identificador da suspeita correspondente. O heartbeat usa identificador zero; a confirmação RESET_NORMAL reutiliza o ID da emergência ativa. Se a NVS da aplicação falhar, o firmware usa um identificador aleatório e regista a falha no Monitor Série; a persistência e a deduplicação precisam de ensaio em reinícios. Os nonces OTAA são guardados separadamente na NVS.

## Bytes no FPort 3

Todos os inteiros com mais de um byte são **big-endian**. O [formatter TTN](../firmware/wearable/js/ttn_payload_formatter.js) implementa esta tabela.

| Byte(s) | Campo | Interpretação |
| --- | --- | --- |
| 0 | Versão | `1` |
| 1 | Tipo | 1 a 5, conforme a tabela anterior |
| 2 | Causa | Bit 0: queda; bit 1: alteração cardíaca experimental. Ambos a zero em SOS manual, heartbeat e confirmação RESET_NORMAL. |
| 3 | Validade | Bit 0: GPS com fix recente; bit 1: BPM válido; bit 2: hora UTC do GPS válida. |
| 4–7 | `event_id` | Contador sem sinal; zero no heartbeat; confirmação RESET_NORMAL usa o ID ativo. |
| 8–11 | `event_time_utc` | Segundos Unix UTC na criação do evento se a hora GPS for válida; zero caso contrário. Para cancelamento, é a hora do cancelamento. |
| 12–15 | Latitude | Graus × 1 000 000, com sinal; zero sem fix. |
| 16–19 | Longitude | Graus × 1 000 000, com sinal; zero sem fix. |
| 20 | BPM médio | Média de estimativas válidas desde o último envio aceite localmente pelo rádio; zero se inválido. O cancelamento não a reinicia. |
| 21 | BPM de referência | Referência experimental; zero se inválido. |
| 22 | Idade da posição | Segundos desde o último fix, saturados em 255; 255 sem fix. |
| 23 | Tempo até cancelar | Segundos desde a deteção da suspeita, arredondados; zero nos restantes tipos. |

`received_at` da TTN deve ser guardado pelo backend como **hora de receção**, separada da hora do evento. A hora do GPS pode faltar; nunca inferir que as coordenadas zero são uma posição válida quando o bit de GPS está desligado. O tipo 3 é uma ocorrência auditável, não uma confirmação de que a central recebeu antes uma emergência. O firmware não espera confirmação de aplicação nem gera mensagens de resposta.

## Estado de validação

O formatter foi exercitado localmente com payloads sintéticos (`node firmware/wearable/js/test_formatter.js`). Isto **não comprova** que o firmware compilou, que os sensores funcionam ou que o uplink chega à TTN ou ao dashboard. O backend tem agora descodificação binária para webhook TTN FPort 3; a configuração e validação fim a fim continuam pendentes. Os formatos dos [ensaios GPS/ADXL335](../firmware/tests/gps_acelerometro_ttn/README.md) e [GPS/ADXL335/SEN0213](../firmware/tests/tres_sensores_ttn/README.md) são sketches históricos separados nas portas 1 e 2.

[`examples.json`](examples.json) continua sem payloads observados; adicionar pares de bytes e descodificação apenas após validar um uplink real desta versão.

O [ensaio FPort 3 com valores fictícios](../firmware/tests/uplink_simulado_fport3/README.md) permite comparar bytes enviados pela LILYGO com os recebidos na TTN. Os seus eventos são artificiais, não validam sensores e não devem ser colocados em `examples.json` como medições reais. A confirmação `reset_normal` (tipo 5) deve corresponder ao mesmo ID da emergência para a qual o operador enfileirou o downlink. A aceitação do downlink pela API da TTN, por si só, não comprova entrega por rádio.
