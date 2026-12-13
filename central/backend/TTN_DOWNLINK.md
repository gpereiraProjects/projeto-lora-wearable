# RESET_NORMAL pela The Things Stack

## Configuração do backend

Criar ou editar o ficheiro local `.env` na pasta do backend e definir estas variáveis.

```dotenv
TTN_MQTT_ENABLED=true
TTN_MQTT_URL=mqtts://eu1.cloud.thethings.network:8883
TTN_MQTT_API_KEY=<chave-mqtt-para-receber-uplinks>
TTN_BASE_URL=https://eu1.cloud.thethings.network
TTN_APPLICATION_ID=grupo4-pratica2
TTN_API_KEY=<chave-com-permissao-para-escrever-na-fila-de-downlinks>
```

Manter ambas as chaves API apenas no ambiente do backend; nunca as enviar para o browser. `TTN_MQTT_API_KEY` autentica a receção de uplinks por MQTT. `TTN_API_KEY` precisa de permissão para escrever na fila de downlinks da aplicação. Para outro cluster TTS, configurar `TTN_BASE_URL` e `TTN_MQTT_URL` com os endereços desse cluster.

No dashboard, escolher **Real** ou **Ambos** e abrir **Dispositivos**. No wearable real, abrir **Configurar identidade na TTN**, indicar o DevEUI e o `device_id` exato mostrado na The Things Stack e escolher **Guardar identidade**. O ID da aplicação é configurado uma vez no backend.

## Receção de uplinks

O backend estabelece uma ligação de saída MQTT com TLS e subscreve `v3/grupo4-pratica2@ttn/devices/+/up`. O endereço e a chave são obtidos na aplicação TTN em **Integrations → MQTT**. Assim, a central local recebe as confirmações `reset_normal` sem endpoint público. Ver o [README do dashboard](../frontend/README.md#receber-dados-reais-da-ttn-por-mqtt).

## Classe C e formato do comando

Na TTN, abrir **General settings → Network layer → LoRaWAN class capabilities**, ativar **Supports class C**, guardar e fazer um novo join. O firmware usa Classe A em estado normal. Durante a emergência persistente, muda para Classe C e pausa a amostragem do ADXL335. [Configuração de Classe C na TTN](https://www.thethingsindustries.com/docs/hardware/devices/troubleshooting/)

Com o filtro **Real** ou **Ambos**, abrir **Incidentes**, escolher a emergência real e selecionar **Assumir acompanhamento**. Em seguida, selecionar **Enviar RESET_NORMAL** e confirmar. O backend pede à TTN que enfileire o payload ASCII não confirmado `RESET_NORMAL` em FPort 4. Ao receber o comando durante uma emergência ativa, o wearable regressa à Classe A, retoma o acelerómetro e transmite `reset_normal` em FPort 3 com o ID da emergência. A confirmação no dashboard depende da receção desse evento por MQTT.

A resposta HTTP da API TTS significa que o downlink foi aceite na fila, não que o rádio o entregou. A entrega depende de Classe C estar ativa para o dispositivo e de cobertura/disponibilidade de downlink no gateway. A TTS envia downlinks Classe C quando existe uma oportunidade de transmissão. Se o comando ficar na fila mas não chegar confirmação correspondente, manter a emergência aberta e verificar os eventos de downlink TTN, cobertura do gateway, configuração Classe C do dispositivo e ligação MQTT.

O firmware principal recupera da NVS a emergência ativa após reinício e conserva a confirmação tipo 5 até receber o ACK LoRaWAN. O firmware principal e o sketch de simulação aceitam também `RESET_NORMAL` pelo Monitor Série a 115200 baud com fim de linha. Essa reposição atua localmente. A confirmação FPort 3 tipo 5 é enviada em resposta ao downlink. O encerramento na central é uma ação separada do operador, com registo do resultado. [Ensaio integrado](../../firmware/tests/README.md#simulação-de-ponta-a-ponta)

Após recuperar uma emergência, o wearable envia a sonda de arranque em FPort 3 logo que entra na nova sessão OTAA. Este uplink permite à rede enviar downlinks em Classe C. A sonda pode ser tentada até três vezes durante a emergência com o intervalo de reenvio do firmware. Em **Live data**, verifica primeiro o uplink da sonda e usa a confirmação `reset_normal` em FPort 3 para validar a reposição.

Em 24 de novembro, a LILYGO recebeu o comando agendado na consola TTN e a TTN recebeu a confirmação com o mesmo ID. O pedido no dashboard, o enfileiramento HTTPS e o tratamento do tipo 5 estão implementados e cobertos por testes de contrato/API. O grupo confirmou a validação funcional/física do percurso integrado LoRaWAN/TTN, incluindo uplink com fix GPS e reposição completa pelo dashboard, com retorno da confirmação do wearable. [Resultados](../../firmware/tests/teste_lora/README.md#resultados-de-24-de-novembro-de-2026)
