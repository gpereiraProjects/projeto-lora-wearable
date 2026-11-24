# RESET_NORMAL pela The Things Stack

## Configuração do backend

Copiar `.env.example` para `.env` e definir:

```dotenv
TTN_MQTT_ENABLED=true
TTN_MQTT_URL=mqtts://eu1.cloud.thethings.network:8883
TTN_MQTT_API_KEY=<chave-mqtt-para-receber-uplinks>
TTN_BASE_URL=https://eu1.cloud.thethings.network
TTN_APPLICATION_ID=grupo4-pratica2
TTN_API_KEY=<chave-com-permissao-para-escrever-na-fila-de-downlinks>
```

Manter ambas as chaves API apenas no ambiente do backend; nunca as enviar para o browser. `TTN_MQTT_API_KEY` autentica a receção de uplinks por MQTT. `TTN_API_KEY` precisa de permissão para escrever na fila de downlinks da aplicação. Para outro cluster TTS, configurar `TTN_BASE_URL` e `TTN_MQTT_URL` com os endereços desse cluster.

No dashboard, em **Real > Dispositivos**, associar cada wearable real ao DevEUI e ao `device_id` exato (em minúsculas) mostrado na The Things Stack. O ID da aplicação é configurado uma vez no backend.

## Receção de uplinks

O backend estabelece uma ligação de saída MQTT com TLS e subscreve `v3/grupo4-pratica2@ttn/devices/+/up`. O endereço e a chave são obtidos na aplicação TTN em **Integrations → MQTT**. Assim, a central local recebe as confirmações `reset_normal` sem endpoint público. Ver o [README do dashboard](../frontend/README.md#receber-dados-reais-da-ttn-por-mqtt).

## Classe C e formato do comando

Nas definições do dispositivo na The Things Stack, ativar suporte a Classe C. O firmware usa normalmente Classe A; depois de entrar numa emergência persistente muda para Classe C e pausa a amostragem do ADXL335. O dashboard coloca na fila o payload ASCII não confirmado `RESET_NORMAL` em FPort 4. O comando só é enviado depois de o operador confirmar explicitamente a ação. O wearable aceita o comando exato apenas enquanto a emergência está ativa, regressa a Classe A, retoma o acelerómetro e transmite um evento de confirmação `reset_normal` em FPort 3 com o ID da emergência ativa. O dashboard só marca o pedido confirmado quando recebe esse evento correspondente por MQTT.

A resposta HTTP da API TTS significa que o downlink foi aceite na fila, não que o rádio o entregou. A entrega depende de Classe C estar ativa para o dispositivo e de cobertura/disponibilidade de downlink no gateway. A TTS envia downlinks Classe C quando existe uma oportunidade de transmissão. Se o comando ficar na fila mas não chegar confirmação correspondente, manter a emergência aberta e verificar os eventos de downlink TTN, cobertura do gateway, configuração Classe C do dispositivo e ligação MQTT.

O wearable persiste o estado de emergência na NVS. Um reset ou ciclo de alimentação não limpa uma emergência ativa; apenas um downlink `RESET_NORMAL` válido o faz. O backend não fecha o incidente quando coloca o comando na fila ou quando confirma a sua execução. O operador encerra o incidente separadamente, depois de registar o resultado.
