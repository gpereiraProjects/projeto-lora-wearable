# Integração LoRaWAN — TTN por MQTT

O backend subscreve uplinks MQTT da TTN e descodifica o payload FPort 3 v1 de 24 bytes. O ensaio isolado de 24 de novembro confirmou uplinks FPort 3 e o downlink de reposição pela consola TTN. O grupo reportou receção de dados no dashboard após associar o DevEUI. O pedido no dashboard, o enfileiramento HTTPS e o tratamento do tipo 5 estão implementados e cobertos por testes de contrato/API. O grupo confirmou a validação funcional/física do percurso integrado LoRaWAN/TTN, incluindo uplink com fix GPS e reposição completa pelo dashboard, com retorno da confirmação do wearable. [Validação](../../../docs/validation.md)

## Percurso dos dados

LILYGO → gateway SenseCAP M2 → The Things Stack Sandbox → ligação MQTT de saída do backend → dashboard local por WebSocket.

Configurar no `.env` do backend:

```dotenv
TTN_MQTT_ENABLED=true
TTN_MQTT_URL=mqtts://eu1.cloud.thethings.network:8883
TTN_APPLICATION_ID=grupo4-pratica2
TTN_MQTT_API_KEY=<chave criada em Integrations → MQTT na TTN>
```

O cliente autentica-se como `grupo4-pratica2@ttn` e subscreve `v3/grupo4-pratica2@ttn/devices/+/up` com QoS 0. Depois de uma reconexão, volta a subscrever o tópico. A ligação é iniciada pelo backend local; não é necessário publicar a API na Internet. O [README do dashboard](../../frontend/README.md#receber-dados-reais-da-ttn-por-mqtt) explica como criar a chave e a escolha de MQTT.

## Identidade e validação

Cada wearable real deve ter um DevEUI próprio na TTN e no registo de dispositivos do dashboard. O `device_id` da TTN pode ser usado para o downlink `RESET_NORMAL`, mas o uplink é associado ao registo interno pelo **DevEUI dos metadados da TTN**, nunca por um ID enviado no payload de rádio. DevEUIs desconhecidos são rejeitados. O gateway é partilhado e não identifica o wearable.

O backend aceita apenas uplinks FPort 3 da aplicação configurada, com payload de 24 bytes na versão 1. Valida o tipo, as flags e os valores antes de atualizar o estado. Emergências e cancelamentos repetidos são deduplicados por dispositivo, `event_id` e tipo. Heartbeats atualizam o último contacto, sem abrir incidentes. O modo Real não inventa leituras quando ainda não há mensagens.

As coordenadas e os BPM do evento são apresentados quando as respetivas flags são válidas. Sem fix no evento atual, o mapa pode mostrar uma posição anterior identificada como desatualizada. O `received_at` da TTN é mantido separadamente da hora GPS do evento, que pode faltar. O payload não inclui bateria, ECG bruto, eixos do acelerómetro, altitude, precisão GPS nem `iAmOk`. A deteção de queda e alteração cardíaca é experimental.

## Downlink de reposição

O operador pode pedir `RESET_NORMAL` pela API HTTPS da TTN, usando `TTN_API_KEY` com permissão de escrita na fila de downlinks. Esta chave é distinta da configuração `TTN_MQTT_API_KEY` para receber uplinks. O aceite HTTP da TTN significa apenas que o comando entrou na fila. O wearable precisa de Classe C durante a emergência e envia um evento `reset_normal` em FPort 3 com o ID da emergência depois de aceitar o comando. O dashboard só marca a reposição como confirmada ao receber esse uplink por MQTT. O incidente é encerrado separadamente pelo operador. Ver [TTN_DOWNLINK.md](../TTN_DOWNLINK.md).

Os endpoints HTTP de receção de uplinks anteriores foram removidos. O endpoint autenticado de GPS do drone é independente deste percurso.
