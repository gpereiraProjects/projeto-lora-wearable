# Protocolo do wearable

O firmware e a central implementam o payload FPort 3 v1 e o comando `RESET_NORMAL` em FPort 4. O ensaio isolado de 24 de novembro confirmou a sonda, o alarme fictício e a reposição pela consola TTN. A central implementa MQTT/TLS, validação do payload, enfileiramento HTTPS e confirmação pelo evento tipo 5. `central/backend/src/ttn/protocol.test.js` cobre os cinco tipos e os bytes exatos do downlink; `ttn/wearable.test.js` cobre ingestão/deduplicação. O grupo confirmou a validação funcional/física do percurso integrado, incluindo uplink com fix GPS, comando de reposição pelo dashboard e confirmação do wearable. [Validação](../docs/validation.md)

## O que é o FPort?

O **FPort** (*frame port*) é um campo do quadro LoRaWAN que identifica a finalidade do payload. Neste projeto, FPort 3 identifica telemetria e eventos enviados pelo wearable e FPort 4 identifica o comando de aplicação `RESET_NORMAL`. [Documentação da The Things Stack](https://www.thethingsindustries.com/docs/hardware/devices/adding-devices/manual/)

## Transporte e eventos

O wearable usa EU868 e OTAA. A aplicação e o dispositivo de teste são `grupo4-pratica2` e `lilygo-teste`. Os uplinks FPort 3 têm 24 bytes. A sonda de arranque, os tipos 1 e 2 e o tipo 5 pedem ACK LoRaWAN. Os heartbeats periódicos, os cancelamentos e o downlink `RESET_NORMAL` são não confirmados. A execução de `RESET_NORMAL` produz uma confirmação de aplicação explícita no uplink tipo 5, com o ID da emergência. Emergências e confirmações têm prioridade sobre cancelamentos e heartbeats. O firmware conserva os bytes dos eventos duráveis ao repetir o envio. A TTN fornece o DevEUI no envelope MQTT e o backend deduplica os eventos por `(dispositivo, event_id, event_type)`. [Entrega e persistência](../firmware/wearable/README.md#rede-airtime-e-persistencia)

| Tipo | Código | Significado |
| --- | ---: | --- |
| SOS manual | 1 | Ativado por três cliques consecutivos no arranque, no estado normal ou durante uma suspeita. |
| Emergência automática | 2 | Suspeita de queda e/ou alteração cardíaca não cancelada na janela local. |
| Suspeita cancelada | 3 | Pressão contínua de 2 s iniciada dentro da janela local de 7 s. Fica em auditoria sem abrir uma emergência. |
| Heartbeat | 4 | Estado periódico a cada 1 minuto em demonstração ou 5 minutos em produção. O envio está sujeito ao orçamento de rádio e fica suspenso durante uma emergência. |
| Confirmação RESET_NORMAL | 5 | Confirmação explícita do comando recebido; usa o ID da emergência que foi reposta. |

O identificador é um contador de 32 bits guardado na NVS antes de cada nova emergência/suspeita. O cancelamento usa o identificador da suspeita correspondente. O heartbeat usa identificador zero; a confirmação RESET_NORMAL reutiliza o ID da emergência ativa. Se a NVS da aplicação falhar, o firmware usa um identificador aleatório e regista a falha no Monitor Série; a persistência e a deduplicação precisam de ensaio em reinícios. Os nonces OTAA são guardados separadamente na NVS.

## Bytes no FPort 3

Todos os inteiros com mais de um byte são **big-endian**. O [formatter TTN](../firmware/wearable/js/ttn_payload_formatter.js) implementa esta tabela.

| Byte(s) | Campo | Interpretação |
| --- | --- | --- |
| 0 | Versão | `1` |
| 1 | Tipo | 1 a 5, conforme a tabela anterior |
| 2 | Causa | Bit 0: queda; bit 1: alteração cardíaca experimental. Ambos a zero em SOS manual, heartbeat e confirmação RESET_NORMAL. |
| 3 | Validade | Bit 0: GPS com fix recente. Bit 1: medição e referência BPM válidas. Bit 2: hora UTC do GPS válida. |
| 4–7 | `event_id` | Contador sem sinal; zero no heartbeat; confirmação RESET_NORMAL usa o ID ativo. |
| 8–11 | `event_time_utc` | Segundos Unix UTC na criação do evento se a hora GPS for válida; zero caso contrário. Para cancelamento, é a hora do cancelamento. |
| 12–15 | Latitude | Graus × 1 000 000, com sinal; zero sem fix. |
| 16–19 | Longitude | Graus × 1 000 000, com sinal; zero sem fix. |
| 20 | BPM médio | Média de estimativas válidas desde o último envio aceite localmente pelo rádio; zero se inválido. O cancelamento não a reinicia. |
| 21 | BPM de referência | Referência experimental; zero se inválido. |
| 22 | Idade da posição | Segundos desde o último fix, saturados em 255; 255 sem fix. |
| 23 | Tempo até cancelar | Segundos desde a deteção da suspeita, arredondados; zero nos restantes tipos. |

`received_at` da TTN indica a **hora de receção**, separada da hora GPS do evento. Quando o bit de GPS está desligado, as coordenadas iguais a zero são marcadores de posição indisponível. O tipo 3 fica em auditoria e pode ser recebido sem alerta prévio.

## Bytes no FPort 4

O comando tem 12 bytes ASCII correspondentes a `RESET_NORMAL`: `52 45 53 45 54 5F 4E 4F 52 4D 41 4C`. O firmware aplica-o a uma emergência ativa, regressa à Classe A e enfileira a confirmação tipo 5 em FPort 3. A reposição USB é local no firmware principal e no sketch de simulação. O tipo 5 está reservado à reposição pedida por downlink. [Configuração do downlink](../central/backend/TTN_DOWNLINK.md)

## Estado de validação

O formatter passa nos testes sintéticos com `node firmware/wearable/js/test_formatter.js`. O backend descodifica o payload binário do envelope MQTT da TTN. Os [ensaios GPS/ADXL335](../firmware/tests/gps_acelerometro_ttn/README.md) e [GPS/ADXL335/SEN0213](../firmware/tests/tres_sensores_ttn/README.md) usam formatos históricos em FPort 1 e 2.

O [ensaio FPort 3 com valores fictícios](../firmware/tests/uplink_simulado_fport3/README.md#sequência-transmitida) contém um heartbeat completo em hexadecimal e Base64. O [registo do ensaio de rádio](../firmware/tests/teste_lora/README.md#resultados-de-24-de-novembro-de-2026) documenta a correspondência do ID entre o alarme fictício e a confirmação `reset_normal` observados na TTN. Num ensaio com o dashboard, comparar o ID dos dois uplinks e o estado final do pedido na central.
