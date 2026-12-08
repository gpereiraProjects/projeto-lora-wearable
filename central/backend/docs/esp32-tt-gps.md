# Fase 1 — GPS do módulo RoboMaster TT

Esta integração recolhe a posição do módulo **ESP32 + NEO-M8N**, mesmo numa bancada. A ingestão GPS, a consola Tello e as missões ArduPilot SITL têm percursos independentes. O sketch inclui uma ponte de comandos Tello para o modo router. A posição e a altitude GNSS continuam a referir-se ao módulo, pelo que o estado de voo é verificado separadamente. [Runbook](../../RUNBOOK-DRONE.md)

## Estrutura e contrato

- `gps_drones`: registo `drone-tt-01`, origem `esp32-gps`, última receção, último relatório e última posição válida.
- `drone_gps_sessions`: maior sequência e hash do último payload por arranque; preservados durante a retenção do histórico.
- `drone_gps_telemetry`: arquivo separado da telemetria dos wearables, com índice por dispositivo/data.
- Migração aditiva e repetível: `migrations/001-drone-gps.sql`. O arranque em PostgreSQL executa-a numa transação com bloqueio de migração. Não é necessário apagar/recriar tabelas existentes. A conta PostgreSQL precisa de permissão para criar estas tabelas.
- Estado **derivado**, não uma coluna que possa ficar online após uma falha: `online` se `serverNow - lastSeen < 10 000 ms`; caso contrário `offline`, incluindo antes do primeiro pacote. A transição é publicada pelo temporizador de 1 s (até cerca de 1 s após o limite). O frontend também expira o estado localmente.
- `lastSeen` e `latest.timestamp` são timestamps UTC do servidor, atribuídos apenas a novas amostras confirmadas na base. `gpsTimestamp` preserva a hora GNSS recebida em `timestamp`; pode ser `null` se ainda indisponível. Não usar o relógio do ESP32 para determinar online/offline.
- Sem fix, o heartbeat continua a provar comunicação com o módulo. `lastPosition` conserva a última posição válida, identificada como antiga; nunca se inventa uma posição `(0,0)` nem se copia a posição de um wearable.

`POST /api/ingest/drones/drone-tt-01/gps`, `Content-Type: application/json`, `Authorization: Bearer <token exclusivo>`:

```json
{
  "deviceId": "drone-tt-01",
  "bootId": "5940b2b6-f9f4-4b96-9c44-bdca3dba64c9",
  "sequence": 0,
  "fix": true,
  "latitude": 40.65,
  "longitude": -7.91,
  "altitude": 485.2,
  "speed": 0.15,
  "satellites": 9,
  "hdop": 1.1,
  "fixAgeMs": 100,
  "timestamp": "2026-11-11T16:00:00.000Z"
}
```

Este JSON ilustra o contrato; não é uma posição real nem deve ser usado como amostra com data fixa. Campos adicionais são rejeitados. Coordenadas em graus WGS84, altitude GPS em metros acima do nível médio do mar, velocidade em **m/s**, HDOP sem unidade. Latitude `[-90,90]`, longitude `[-180,180]`, altitude `[-1000,50000]`, velocidade `[0,400]`, satélites inteiros `[0,100]`, HDOP `[0,100]`, idade do fix `[0,5000]` ms. Os limites são de validação do sensor, não limites de voo. HDOP não é uma precisão em metros e não é usado para autorizar navegação.

Sem fix: `fix:false`, latitude, longitude, altitude, speed, hdop e fixAgeMs **null**. Satélites podem continuar disponíveis ou ser null. Com fix, latitude, longitude e idade são obrigatórias; altitude, velocidade, satélites e HDOP podem ser null. Todos os campos do contrato têm de estar presentes. A hora GNSS, quando fornecida numa nova amostra, tem de estar a até cinco minutos da hora do servidor. O painel só identifica a posição como recente se a idade recebida mais o tempo decorrido for até 5 s e, havendo hora GNSS, essa hora também estiver a até 5 s do servidor. O servidor deve ter o relógio UTC sincronizado.

Cada arranque gera um UUID v4 aleatório e a sequência uint32 aumenta por amostra (saltos são permitidos se a rede perder pacotes). A repetição **exata da última amostra do arranque atual** devolve `200`, sem duplicar registos, atualizar lastSeen ou emitir nova posição. Uma amostra nova confirmada devolve `202`. Sequências antigas/alteradas e regressos a arranques conhecidos já substituídos devolvem `409`. Pacotes antigos não são reintroduzidos quando o arquivo expira. O dispositivo descarta backlog e envia o estado atual após reconexão.

Outros códigos: `401` credencial errada, `422` contrato/data inválida, `429` nova amostra a menos de 500 ms da anterior (`Retry-After: 2`), `503` ingestão sem credencial ou armazenamento indisponível. A cadência normal é **2 s**. O limite é por serviço/dispositivo e protege a cadência normal; não substitui limitação de tráfego no proxy de uma instalação pública.

## Credencial e arranque

Na pasta `central/backend`:

```powershell
npm run device:tt:provision
```

Gera uma credencial aleatória de 256 bits em `firmware/tt_gps/guardian_tt_config.h` (ignorado pelo Git), sem a imprimir. O comando recusa sobrescrever a configuração existente. Guardar a linha **DRONE_TT_TOKEN_SHA256** que o script devolve no perfil privado `central/backend/.env.drone-tt`, carregado pelo backend e pelo proxy. O Bearer é exclusivo da ingestão de GPS. Para rodar a credencial, preparar outro config, carregar o firmware com o novo token e reiniciar ambos os serviços com o hash correspondente.

Configurar localmente o SSID, a palavra-passe, a CA em `GUARDIAN_ROOT_CA` e o URL de ingestão.

```text
https://<TT_HTTPS_HOST>:3443/api/ingest/drones/drone-tt-01/gps
```

Manter `GUARDIAN_ALLOW_HTTP=false`. O certificado do proxy deve identificar o IP usado no URL. O proxy aceita TLS 1.2 ou superior e encaminha apenas o POST autenticado para a API HTTP em `127.0.0.1:3001` por omissão. O dashboard conserva os seus percursos `/api` e `/ws` via Vite. [Configuração HTTPS e teste Windows](esp32-tt-https.md)

Com PostgreSQL disponível, iniciar o backend. A migração e a limpeza de retenção ocorrem antes de o servidor aceitar pedidos. O operador consulta os dados em **Drone**, no painel GPS do ESP32 RoboMaster TT, ou através de `GET /api/gps-drones`. As posições chegam no campo `gpsDrones` do evento `snapshot` em `/ws`. A API e o WebSocket reservam estes dados ao operador.

Esta fase segue a arquitetura existente de **um processo backend**. A escrita PostgreSQL tem bloqueio por dispositivo e é transacional, mas o cache de snapshots, as sessões de login e o broadcast existentes são locais ao processo. Não distribuir ingestão e browsers por várias instâncias sem acrescentar um mecanismo partilhado de eventos/cache.

## Firmware e UART

O sketch atual usa LEDC nativo compatível com Arduino-ESP32 **2.x/3.x** e **TinyGPSPlus 1.0.3**, sem RMTT_Libs. O core de referência instalado é **3.3.12**. Manter a flash de **2 MB** e `esp32:esp32:esp32:FlashSize=2M,PartitionScheme=minimal`. Ver [compilação e diagnóstico](../../../firmware/tt_gps/README.md) e [duas interfaces](drone-bench-phase1.md).

- NEO-M8N TX → **GPIO26** do TT, GND comum, alimentação de acordo com a placa GPS já ensaiada e sinal UART com nível compatível com 3,3 V. Não assumir que qualquer breakout tolera a mesma alimentação.
- UART2, RX=26, TX não usado, **9600 baud** no exemplo; ajustar só se o GPS ensaiado tiver outra velocidade.
- GPIO26 fica reservado ao GPS. O sketch usa RGB nativo, sem inicialização de I²C, matriz ou ToF.
- RGB PWM nativo: R=GPIO32, G=GPIO33, B=GPIO25. Na ausência de NTP, UTC GNSS recente e coerente pode inicializar o relógio; a validação TLS permanece estrita.
- Leitura contínua NMEA na tarefa principal; HTTP numa tarefa separada, fila com uma amostra substituível, timeouts e uma repetição idêntica em erro temporário. Sem rede não se acumula histórico para reproduzir depois.
- Envia heartbeat a cada 2 s mesmo sem fix. RGB: vermelho sem Wi-Fi, amarelo com Wi-Fi e sem fix recente, verde com Wi-Fi e fix recente. **A cor não confirma aceitação HTTP**; consultar `GPS HTTP status` a 115200 baud e o dashboard.
- A ponte do modo router usa UDP 8889 e encaminha comandos permitidos para a UART1 interna (RX23/TX18, 1 Mbit/s). Requer um token próprio alinhado entre `GUARDIAN_TELLO_BRIDGE_TOKEN` e `TELLO_RELAY_TOKEN`. Em modo direto o PC comunica por UDP com o Tello.
- O ensaio de 11/11/2026 validou a ingestão HTTPS do firmware dessa data, com fix de posição ainda pendente. Ver o guia HTTPS abaixo.

Biblioteca GPS: [TinyGPSPlus](https://github.com/mikalhart/TinyGPSPlus).

## Retenção e testes

Arquivo PostgreSQL de **7 dias**, limpeza no arranque e de hora a hora; pode haver até cerca de uma hora adicional entre limpezas. A última posição e os marcadores de sequência por arranque são preservados, mesmo depois da limpeza, para mostrar a última posição conhecida e impedir replay. Não se apagam sessões de deduplicação automaticamente. A 2 s são cerca de 43 200 amostras/dia por dispositivo. Ajustar a política numa fase posterior se forem adicionados dispositivos. Em modo `STORAGE=memory`, o arquivo de desenvolvimento fica limitado a 1000 amostras; um reinício do processo perde os dados e a deduplicação. Para ensaiar persistência e retenção usar PostgreSQL.

```powershell
# central/backend
npm test
npm run check
npm run test:gps:postgres
# central/frontend
npm test
npm run build
```

O teste PostgreSQL cria/apaga apenas uma base com nome aleatório `guardian_gps_test_<uuid>`; usa `POSTGRES_TEST_URL` ou o PostgreSQL de desenvolvimento na porta 55432. Testa migração repetida, persistência, múltiplos escritores, rollback, deduplicação, perda de fix, retenção e replay após reinício.

Ensaio físico: (1) TT ligado só por USB e GPS sem fix: online, sem mapa até ao primeiro fix; (2) obter fix ao ar livre e confirmar coordenadas/satélites/HDOP; (3) interromper NMEA mantendo Wi-Fi: continua online, posição antiga identificada; (4) desligar o módulo: offline após 10 s mais até 1 s do temporizador, sem apagar a última posição; (5) religar: novo bootId e recuperação; (6) reiniciar o backend PostgreSQL: recuperar última posição sem a marcar atual; (7) confirmar que nenhum passo altera missões ou transmite comandos de voo.

## HTTPS configurado no ensaio físico

Ver a [configuração HTTPS e os resultados dos ensaios](esp32-tt-https.md). A configuração do TT usa HTTPS com validação de certificado e HTTP desativado desde a primeira validação física.
