# Integração LoRaWAN — identidade e telemetria

## Identidade de cada protótipo

Fluxo acordado: LILYGO → SenseCAP M2-EU868 → The Things Stack Sandbox → backend → dashboard.

O código da API está em `backend/src`, em JavaScript. O dashboard React + Vite está em `frontend/src`, com JavaScript e JSX. Cada pasta instala as suas dependências e não existe pacote partilhado. A validação das mensagens está em `backend/src/domain/contracts.js`.

O gateway já está ligado ao The Things Stack Sandbox. O backend valida eventos FPort 3 gerados pelo simulador, mas o adaptador nativo deste servidor ainda não está implementado: o webhook abaixo recebe um formato normalizado por um bridge de confiança. O decoder ChirpStack é mantido por compatibilidade e não deve ser ligado diretamente ao formato nativo do The Things Stack.

Cada protótipo real deve ter um DevEUI próprio, configurado no firmware LoRaWAN e registado no servidor de rede. O dashboard associa esse DevEUI ao ID interno do protótipo, por exemplo PROTO-01. O ID interno identifica o registo da aplicação; não substitui o DevEUI.

No separador Dispositivos:
1. Registar ID interno, nome, origem real e DevEUI, ou registar primeiro e associar o DevEUI depois.
2. O DevEUI tem 16 caracteres hexadecimais. São aceites separadores ":" e "-"; o backend conserva maiúsculas sem separadores.
3. O mesmo DevEUI não pode estar associado a dois protótipos.
4. A atribuição de um dispositivo a um técnico continua disponível na API/interface anterior; a vista ativa do operador está centrada no wearable e não apresenta o separador Técnicos.
5. Não é possível iniciar um trabalho real sem dispositivo/DevEUI associado, nem trocar essas associações com trabalhos ativos.

Na receção, o backend procura o DevEUI nos dispositivos reais registados e escolhe o ID interno correspondente. Emissores desconhecidos são rejeitados, não criados automaticamente. O gateway é partilhado por vários dispositivos e não é usado como identidade do técnico.

DevEUI não é um segredo nem constitui autenticação isoladamente. A validação LoRaWAN e as chaves pertencem ao servidor de rede e ao firmware. A integração HTTP exige INGEST_TOKEN. Não guardar AppKey, NwkKey ou chaves de sessão no dashboard, formulários ou payload das medições.

## Endpoint JSON normalizado (bridge de confiança)

POST /api/ingest/webhook
Authorization: Bearer <INGEST_TOKEN>

    {
      "devEui": "0102030405060708",
      "id": "54c99d1a-ad46-4c64-b978-4f7f37d090ee",
      "timestamp": "2026-11-04T12:00:00.000Z",
      "rssi": -81,
      "heartRate": 82,
      "heartRateQuality": "valid",
      "battery": 91,
      "fall": false,
      "sos": false,
      "iAmOk": false
    }

Os identificadores e valores são exemplos fictícios. Atualizar hora e UUID para os ensaios; o uplink é aceite numa janela de cinco minutos. O bridge obtém o DevEUI dos metadados do servidor, nunca de um campo livre do payload dos sensores. deviceId interno não é necessário; se for enviado, tem de corresponder ao registo associado.

O UUID do evento deve manter-se numa retransmissão. O backend deriva um UUID por origem/DevEUI/evento, para uma mensagem repetida não duplicar leituras e para o mesmo UUID em protótipos diferentes não colidir. A janela recente em memória mantém 5000 leituras; a tabela SQL tem unicidade por UUID.

Este endpoint é para um bridge autenticado e confiável. Não transforma LoRa ponto a ponto em LoRaWAN nem autentica diretamente um sinal de rádio.

## Integração HTTP ChirpStack v4

POST /api/ingest/chirpstack?event=up
Authorization: Bearer <INGEST_TOKEN>

    {
      "deduplicationId": "54c99d1a-ad46-4c64-b978-4f7f37d090ee",
      "time": "2026-11-04T12:00:00.000Z",
      "deviceInfo": {
        "devEui": "0102030405060708",
        "applicationId": "application-example"
      },
      "fCnt": 42,
      "fPort": 1,
      "rxInfo": [{"rssi": -81}],
      "object": {
        "heartRate": 82,
        "heartRateQuality": "valid",
        "fall": false,
        "sos": false
      }
    }

O codec do servidor deve produzir object com as medições normalizadas. Dados binários sem codec não são interpretados pelo backend. A identidade vem de deviceInfo.devEui; a hora vem de time; o RSSI vem de rxInfo. Valores deviceId/devEui/id/timestamp/rssi colocados dentro de object não substituem os metadados do envelope.

A API guarda DevEUI, origem, applicationId, fCnt, fPort e identificador original do evento na telemetria. A tabela mostra o DevEUI associado e o último emissor recebido. Incidentes conservam também o DevEUI registado na deteção.

CHIRPSTACK_APPLICATION_ID, se configurado, restringe a aplicação aceite. Deduplicação de retransmissões da integração não substitui a proteção de contadores/replay e a validação criptográfica do servidor LoRaWAN.

A configuração do gateway, rede EU868, servidor, credenciais, DevEUIs e codec cabe aos outros membros do grupo. Confirmar a versão/formato do servidor: este adaptador é para ChirpStack v4; outros formatos requerem adaptação ou o bridge normalizado.

Fontes oficiais consultadas:
- https://www.chirpstack.io/docs/chirpstack/integrations/events.html
- https://www.chirpstack.io/docs/chirpstack/integrations/http.html
- https://wiki.seeedstudio.com/Network/SenseCAP_Network/SenseCAP_M2_Multi_Platform/SenseCAP_M2_MP_Gateway_LNS_Configuration/

## MQTT e payload de rádio

SenseCapMqttAdapter reutiliza o decoder de eventos ChirpStack v4; ainda não existe cliente MQTT/subscrição configurado. O transporte futuro deve autenticar-se no broker, receber apenas tópicos autorizados e encaminhar pelo mesmo Engine.ingestUplink. Não chamar diretamente o motor com um deviceId fornecido por rádio.

O payload binário do sensor não necessita de transportar o ID interno do dashboard, o DevEUI ou um UUID do servidor em cada mensagem: o servidor fornece a identidade no evento de integração. O [firmware modular](../../../protocol/README.md) codifica FPort 3 com 24 bytes versionados, SOS manual, emergência automática, cancelamento auditável e heartbeat de 30 minutos. O backend já implementa o modelo de eventos e a simulação FPort 3, mas ainda não implementa a descodificação binária nem a subscrição MQTT da TTN. O ECG bruto não é enviado; os algoritmos e a cadência de rádio ainda não foram validados na placa.

## GPS e botões

O campo gps de Telemetry é opcional e exclusivo do dispositivo.

Com posição válida:

    "gps": {
      "fix": true,
      "latitude": 38.72,
      "longitude": -9.14,
      "capturedAt": "2026-11-04T12:00:00.000Z",
      "accuracy": null,
      "altitude": 30,
      "satellites": 8
    }

Sem posição válida:

    "gps": {
      "fix": false,
      "capturedAt": "2026-11-04T12:01:00.000Z",
      "satellites": 0
    }

Coordenadas em graus decimais; accuracy em metros ou null se desconhecida; altitude em metros, opcional e com referência a acordar. capturedAt é a aquisição UTC. Sem fix não enviar coordenadas fictícias 0,0. Se não houver informação GPS, omitir gps.

O backend preserva a última posição válida. Não existe recolha de localização do telemóvel. SEN0213 exige cálculo de bpm/qualidade no firmware e ADXL335 exige amostragem/calibração local. O formato FPort 3 não envia `iAmOk`: o cancelamento de suspeita é um evento próprio para auditoria e o SOS manual não pode ser cancelado no wearable. Os campos `fall`, `sos` e `iAmOk` aqui descritos pertencem ao contrato anterior do backend; é necessária adaptação explícita antes de integrar o dispositivo real.

O firmware contém lógica local para o buzzer, ainda por testar na placa; não recebe comandos de buzzer/LED por downlink. Não há comando de voo nem despacho do Tello implementado. As experiências com ArduPilot SITL são separadas do Tello.
