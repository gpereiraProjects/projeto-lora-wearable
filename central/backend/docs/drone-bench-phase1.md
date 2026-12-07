# Drone — Fase 1: bancada com duas interfaces, sem voo

## Topologia

| Interface | Rede | Uso |
|---|---|---|
| A | Router/hotspot principal, 2,4 GHz para o ESP32 | Internet/integrações existentes e GPS HTTPS `TT_HTTPS_HOST:3443` |
| B | AP direto `TELLO-…`/`RMTT-…` | IPv4 do PC em `TELLO_BIND`; Tello `192.168.10.1:8889`; estado entra no PC em UDP 8890 |

Manter as duas interfaces ligadas em sub-redes diferentes. O ESP32 usa o SSID
de A. Não configurar o Tello em Station/router nesta fase. O modo Wi-Fi Station
do sketch pertence ao ESP32 e não reconfigura o rádio do Tello.

O gateway Tello corre no processo backend. A entrada HTTPS GPS é separada e
encaminha apenas o POST autenticado. UDP 11111 fica livre para a Fase 2: o gateway
não ocupa essa porta nem inicia stream. ArduPilot SITL continua independente.

## Preparação

1. Identificar os dois IPv4 com `Get-NetIPAddress -AddressFamily IPv4`.
2. Confirmar que B pertence à interface no AP Tello, não ao drone. DHCP costuma
   atribuir `192.168.10.x` ao PC; não assumir um último octeto. Manter a rota Internet em A.
3. Fechar outros clientes SDK. Permitir no firewall apenas o tráfego necessário
   na rede/interface pretendida: GPS TCP 3443 em A; respostas UDP e estado UDP
   8890 em B. UDP 11111 destina-se à Fase 2.
4. Preservar a configuração PostgreSQL e integrações existentes. Não ativar voo.

## Arranque PowerShell

Cada bloco começa na raiz do projeto, num terminal separado. **Substituir os
endereços de exemplo pelos IPv4 reais do PC.**

```powershell
Set-Location .\central\backend
$env:TELLO_ENABLED = 'true'
$env:TELLO_FLIGHT_ENABLED = 'false'
$env:TELLO_HOST = '192.168.10.1'
$env:TELLO_BIND = '192.168.10.2' # EXEMPLO: IPv4 B do PC
$env:HOST = '127.0.0.1'
$env:PORT = '3001'
$env:DRONE_ENABLED = 'false'
$env:DRONE_EXECUTION_ENABLED = 'false'
npm start
```

O backend valida a interface e abre UDP 8890, sem transmitir comandos Tello
automaticamente. Erros ficam na consola e no snapshot; um novo probe volta a
validar e pode recuperar o recetor. `Ctrl+C` fecha o recetor e cancela pedidos.

```powershell
Set-Location .\central\backend
$env:TT_HTTPS_HOST = '192.168.1.100' # EXEMPLO: IPv4 A do PC
$env:TT_HTTPS_PORT = '3443'
$env:API_PROXY_TARGET = 'http://127.0.0.1:3001'
$env:TT_TLS_KEY = '.tt-tls/server.key'
$env:TT_TLS_CERT = '.tt-tls/server.pem'
node scripts/tt-gps-https.js
```

`DRONE_TT_TOKEN_SHA256` deve existir no ambiente ou `.env`, igual no backend e
na entrada HTTPS. O certificado deve ter SAN correspondente ao endereço de
`GUARDIAN_GPS_URL`, e a CA emissora deve estar no config privado ESP32. Não é
necessário expor a API de controlo na LAN.

O upstream aceita `API_PROXY_TARGET` como origem HTTP sem caminho/credenciais.
Se omitido, usa `HOST`/`PORT`; binds wildcard são convertidos em loopback.
A omissão final é `http://127.0.0.1:3001`. Se a API mudar, atualizar também o
proxy do frontend. Certificados/config privados são preparados localmente, não
estão incluídos no repositório.

```powershell
Set-Location .\central\frontend
npm run dev
```

Abrir `http://127.0.0.1:5173`, autenticar como operador, abrir **Drone** e carregar
em **Testar ligação Tello**. Só são enviados `command` e `battery?`. A consola
separa handshake, bateria/idade, estado 8890/idade/contador, altitude/ToF/tempo/
temperatura e causa de erro. Fix ESP32 não confirma voo.

## Confirmação PowerShell pela mesma API

Com o backend ativo, usar a própria API para partilhar o mesmo recetor UDP:

```powershell
$base = 'http://127.0.0.1:3001/api'
$credential = Get-Credential -UserName 'operador@guardian.local' -Message 'Conta de operador existente'
$login = @{ email=$credential.UserName; password=$credential.GetNetworkCredential().Password } | ConvertTo-Json
Invoke-RestMethod "$base/auth/login" -Method Post -ContentType 'application/json' -Body $login -SessionVariable guardian
Invoke-RestMethod "$base/tello/probe" -Method Post -ContentType 'application/json' -Body '{}' -WebSession $guardian | ConvertTo-Json -Depth 6
Invoke-RestMethod "$base/tello/status" -WebSession $guardian | ConvertTo-Json -Depth 6
```

Confirmar `enabled=true`, `flightEnabled=false`, `sdkConfirmedAt` preenchido,
`connected=true`, bateria/`batteryUpdatedAt` recentes, `stateListening=true`,
`statePackets` crescente, `stateFresh=true` e `lastError=null`. O handshake pode
terminar antes do primeiro pacote: consultar novamente para validar 8890.

Sem tráfego válido durante mais de 5 s, estado/bateria deixam de ser recentes.
Valores anteriores continuam identificados como históricos. Telemetria sozinha
não confirma handshake nem limpa falhas. Desativado, o probe devolve
`enabled=false`, `connected=false` e `disabledReason`.

Não executar `scripts/probe-tello.js` ao mesmo tempo que o gateway integrado:
ambos precisam da porta 8890 e seriam clientes SDK concorrentes. Para usar esse
CLI, parar primeiro o gateway. O suporte `--video` continua nesse diagnóstico,
não na Fase 1 integrada.

## ESP32, aceitação e testes

Seguir [firmware TT](../../../firmware/tt_gps/README.md). Confirmar HTTP 202,
contadores NMEA, hora NTP/GNSS e receção no dashboard. Testar sem fix, fix exterior,
NMEA interrompido, Wi-Fi interrompido, ausência de NTP com GNSS válido e recuperação.
Sem NTP nem GNSS UTC válido, HTTPS continua bloqueado; nunca desativar TLS.

```powershell
# central/backend
npm run check
node --test src/telloGateway.test.js src/gpsProxyTarget.test.js
npm test
# central/frontend
npm test
npm run build
```

Os novos testes injetam sockets UDP em memória, sem contactar hardware mesmo ao
testar `command()`. Testes antigos de integração exigem sockets localhost.
Esta fase não inclui keepalive de voo, vídeo descodificado ou validação de
controlo físico. Manter `TELLO_FLIGHT_ENABLED=false`.
