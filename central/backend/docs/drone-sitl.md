# LoRa Guardian — integração ArduPilot SITL no Windows

Este documento regista a fase inicial de **leitura de telemetria** e a verificação de 11/11/2026. O backend ganhou posteriormente avaliação de despacho e um executor SITL opcional. Consultar [despacho](drone-dispatch.md) e [execução](sitl-execution.md) para o estado atual; nenhuma destas funções controla o Tello.

## Implementação

Backend deste repositório: `central/backend/`.
Express 5, ES modules, sessões existentes e permissões de operador preservados.
Nenhuma dependência nova. `src/drones/drone.js` contém DroneAdapter, leitor MAVLink e MissionManager.
`src/index.js` inicia e termina o adaptador; `src/http/app.js` e `src/http/dronesRoutes.js` montam as rotas depois da autenticação e da verificação de operador.
O adaptador de leitura está desativado por omissão. Nesta fase inicial apenas recebia telemetria; o executor SITL posterior pode enviar comandos quando ativado explicitamente com `DRONE_EXECUTION_ENABLED=true` e sujeito às suas verificações.

MAVLink 1/2: HEARTBEAT, SYS_STATUS, GPS_RAW_INT e GLOBAL_POSITION_INT, CRC_EXTRA, truncagem de zeros v2 e filtragem por system/component ID.
Pacotes assinados são rejeitados: não existe verificação de chaves/replay nesta fase.
Campos de modo/estado são numéricos MAVLink; altitude MSL e altitude relativa estão identificadas e expressas em metros.
São mantidos os últimos valores com timestamps; `connected`, `positionFresh` e `gpsFresh` expiram ao fim de 5 segundos.
TCP volta a ligar após falha. UDP recebe apenas em loopback; o endpoint UDP representa a porta local de receção.
Loopback e `simulationOnly` exprimem a configuração pretendida; não provam que a origem é SITL. Não encaminhar aeronaves reais para estas portas.

## Verificação realizada em 11/11/2026

Mission Planner instalado e aberto; inicialmente não havia SITL a escutar.
A configuração guardada inclui uma ligação TCP SITL na porta 5760.
Validada uma instância isolada do ArduCopter instalado, sem alterar o EEPROM do Mission Planner:
TCP 127.0.0.1:5760, system/component 1/1, heartbeat recente, `armed=false`, posição 40/-8,
GPS fixType=6 com 10 satélites, bateria 12.6 V. A instância de teste foi terminada.
43 testes passaram, incluindo os testes existentes, permissões da API, CRC, fragmentação, perda de atualidade,
aprovação e transporte TCP sem bytes enviados. Verificação de sintaxe passou.
Os testes de rede exigiram execução fora do isolamento do agente; a primeira execução isolada falhou com EACCES.

## Testes rápidos

Na pasta backend, com Node >=22.12 e dependências instaladas:

```powershell
npm ci
npm test
npm run check
& .\scripts\test-sitl.ps1
```

O último comando cria uma instância SITL isolada durante 30 segundos, imprime a telemetria e termina apenas essa instância.
Não deve haver outra instância na porta 5760. Os logs ficam na pasta temporária indicada.
O script usa os parâmetros atuais `MAV1_POSITION=2` e `MAV1_EXT_STAT=2`.
Em firmware antigo, usar `SR0_POSITION=2` e `SR0_EXT_STAT=2` no ficheiro de parâmetros.

Para verificar um simulador já aberto:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 5760 -ErrorAction SilentlyContinue
$env:DRONE_ENDPOINT = 'tcp://127.0.0.1:5760'
$env:DRONE_PROBE_MS = '30000'
node .\scripts\probe-drone.js
```

O probe sai com código 1 se não receber heartbeat e posição recentes. GPS 3D deve ser confirmado no resultado antes de aprovar uma missão.
Se só chegar heartbeat, ativar os fluxos POSITION e EXT_STAT no SITL/Mission Planner. O backend não os pede automaticamente.

## Usar a API com SITL

Iniciar o SITL no separador Simulation do Mission Planner, sem armar. Configurar os fluxos acima no simulador.
Se o Mission Planner já usa a ligação TCP, preferir um espelho dedicado: SETUP / Advanced / MAVLink Mirror,
UDP Client para 127.0.0.1:14551, com escrita desativada. Não reutilizar uma porta UDP já ocupada.
Se usar MAVProxy, criar um output dedicado `--out=udp:127.0.0.1:14551`.
O espelho deve pertencer à ligação SITL, nunca à de uma aeronave real.

Noutro PowerShell, na pasta backend:

```powershell
$env:DRONE_ENABLED = 'true'
$env:DRONE_ENDPOINT = 'tcp://127.0.0.1:5760'
# Se usar espelho/MAVProxy, substituir a linha anterior por:
# $env:DRONE_ENDPOINT = 'udp://127.0.0.1:14551'
$env:DRONE_SYSTEM_ID = '1'
$env:DRONE_COMPONENT_ID = '1'
npm run start:demo
```

`start:demo` usa a configuração de demonstração existente. Para PostgreSQL, manter a configuração habitual e usar `npm start`.
Para desligar a integração, usar `$env:DRONE_ENABLED='false'` e reiniciar o backend.

Num segundo PowerShell, autenticar como operador:

```powershell
$base = 'http://127.0.0.1:3001/api'
$credential = Get-Credential -UserName 'operador@guardian.local' -Message 'Credenciais do operador LoRa Guardian'
$login = @{email=$credential.UserName; password=$credential.GetNetworkCredential().Password} | ConvertTo-Json
Invoke-RestMethod "$base/auth/login" -Method Post -ContentType 'application/json' -Body $login -SessionVariable guardian
Invoke-RestMethod "$base/drone/status" -WebSession $guardian | ConvertTo-Json -Depth 6
Invoke-RestMethod "$base/drone/telemetry" -WebSession $guardian | ConvertTo-Json -Depth 6
```

Esperar `connected=true`, `positionFresh=true`, `gpsFresh=true`, GPS fixType >=3 e `heartbeat.armed=false`.
Parar o simulador deve fazer `connected=false` em até 5 segundos; valores anteriores conservam timestamps.
Sem login: 401. Técnico: 403 em todas as rotas de drone.

## Preparar e aprovar uma missão simulada

Escolher um destino a menos de 500 metros da posição recebida. O exemplo só é adequado ao home de teste 40/-8:

```powershell
$body = @{destination=@{latitude=40.0001; longitude=-8.0; relativeAltitudeM=10}} | ConvertTo-Json
$mission = Invoke-RestMethod "$base/drone/missions" -Method Post -ContentType 'application/json' -Body $body -WebSession $guardian
$mission | Format-List
Invoke-RestMethod "$base/drone/missions" -WebSession $guardian
# Só executar a linha seguinte após o operador rever o destino e decidir aprovar:
$approval = @{confirmation="APROVAR SIMULACAO $($mission.id)"} | ConvertTo-Json
Invoke-RestMethod "$base/drone/missions/$($mission.id)/approve" -Method Post -ContentType 'application/json' -Body $approval -WebSession $guardian
```

Rascunhos imutáveis, limite 100, validade 5 minutos, latitude/longitude válidas e altitude relativa 2–50 m.
Aprovação exige texto exato, operador autenticado, heartbeat/posição/GPS recentes e GPS 3D.
O estado passa a `approved_for_simulation`; não se transmite nada ao drone.
`POST /api/drone/missions/:id/execute` devolve 501 por omissão; com o executor SITL ativado, exige confirmação separada e as verificações descritas em [execução](sitl-execution.md).
Rascunhos e aprovações estão em memória e desaparecem no reinício; não constituem um registo de auditoria persistente.
O executor posterior usa GUIDED, valida novamente estado e limites e mantém histórico temporário em memória; não implementa upload de missão AUTO. Ver [execução](sitl-execution.md). O [despacho](drone-dispatch.md) associa uma avaliação a um alerta, mas não envia autonomamente uma missão ao receber um uplink LoRaWAN.

## RoboMaster TT

O gateway Tello no backend serve o SDK e o vídeo do RoboMaster TT. Este adaptador MAVLink é exclusivo do ArduPilot SITL. [Runbook do drone](../../RUNBOOK-DRONE.md)
Não presumir navegação GPS nativa, nem converter um destino GPS em movimentos TT sem uma solução de localização e controlo validada.

## Fontes do protocolo e configuração

- [ArduPilot — Using SITL](https://ardupilot.org/dev/docs/using-sitl-for-ardupilot-testing.html)
- [ArduPilot — alterações de nomes de parâmetros](https://ardupilot.org/copter/docs/common-param-name-changes.html)
- [MAVLink — serialização e CRC](https://mavlink.io/en/guide/serialization.html)
