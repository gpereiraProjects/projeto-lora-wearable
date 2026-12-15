# Runbook — operação e testes locais do drone

> Os enderecos 192.0.2.0/24 sao exemplos de documentacao: substitui-os pelos da tua rede. Os enderecos tecnicos do Tello mantem-se.

Este procedimento cobre o ESP32 RoboMaster TT com GPS NEO-M8N, a entrada HTTPS de GPS, o backend, o dashboard e o DJI Tello em **modo direto, com duas interfaces de rede no PC**. Começar sem hardware, validar o GPS e só depois ligar o Tello. O voo é uma etapa opcional e supervisionada, habilitada explicitamente no perfil privado.

Os comandos partem da **raiz do repositório**, salvo indicação em contrário. Substituir os placeholders entre `<...>` antes de executar. Usar um terminal normal para o dashboard; apenas a gestão da Firewall exige PowerShell **como Administrador**. Não publicar os ficheiros `.env*`, `guardian_tt_config.h`, certificados privados nem binários de firmware com credenciais.

Os procedimentos seguintes exercitam funcionalidades já implementadas: GPS HTTPS autenticado, gateway SDK, vídeo, comandos com salvaguardas e diagnóstico. O grupo também validou a revisão atual na unidade física, incluindo rede, GNSS, vídeo e voo supervisionado. Os procedimentos seguintes permitem reproduzir os ensaios, preservando as salvaguardas operacionais. [Validações concluídas](../docs/validation.md#validações-funcionais-e-físicas-concluídas).

## 1. Topologia e portas locais

| Componente | Endereço / porta | Papel |
| --- | --- | --- |
| PostgreSQL 17 no Docker | `127.0.0.1:55432` → contentor `5432/TCP` | Persistência local; volume mantido entre sessões. |
| Backend principal | `http://127.0.0.1:3001` | API, autenticação do operador, GPS, WebSocket e gateway Tello. |
| Dashboard Vite | `http://127.0.0.1:5173` | Encaminha `/api` e `/ws` para o backend; não precisa de uma variável GPS própria. |
| Proxy HTTPS GPS | `https://<TT_HTTPS_HOST>:3443/api/ingest/drones/drone-tt-01/gps` | Única entrada LAN deste procedimento; recebe os POST do ESP32. |
| Tello SDK | `192.168.10.1:8889/UDP` | Destino dos comandos; o PC mantém um socket de controlo em `TELLO_BIND:TELLO_LOCAL_PORT` (porta local por omissão: 9000). Não alternar a porta local entre pedidos: o equipamento pode manter as respostas na primeira porta da sessão. |
| Estado Tello | `<IP_TELLO_USB>:8890/UDP` no PC | Receção contínua de bateria e estado, com origem no Tello `192.168.10.1`. |
| Vídeo Tello | `<IP_TELLO_USB>:11111/UDP` no PC | Entrada do vídeo codificado do Tello no FFmpeg; conversão para MJPEG servido em HTTP pelo backend. |

- **Interface A:** hotspot/router de 2,4 GHz, com o PC em `<TT_HTTPS_HOST>` e o ESP32 ligado à mesma rede. Pode dar acesso à Internet/NTP e aos serviços já configurados do projeto.
- **Interface B:** adaptador Wi-Fi USB ligado diretamente ao AP do Tello. O PC recebe `<IP_TELLO_USB>` em `192.168.10.2` a `192.0.2.11`; o drone mantém `192.168.10.1`. `TELLO_BIND` fixa esta interface para UDP. Preservar a ligação da interface A.
- O ESP32 usa a rede A para GPS. O firmware atual também contém AP e ponte UART/UDP do TT; **essa ponte e os controlos de router/descoberta não são usados neste procedimento direto**. Não mudar `TELLO_ROUTER_MODE` para `true` para resolver um problema de IP da interface USB.

`central/backend/scripts/tt-gps-https.js` exige TLS 1.2 ou superior. Termina TLS com `TT_TLS_KEY` e `TT_TLS_CERT`, valida o SHA-256 do Bearer contra `DRONE_TT_TOKEN_SHA256` em tempo constante e só admite `POST /api/ingest/drones/drone-tt-01/gps`. Outros caminhos ou métodos devolvem 404. Encaminha o pedido por HTTP para `API_PROXY_TARGET` ou, na sua ausência, usa `HOST` e `PORT`, com omissão em `http://127.0.0.1:3001`. `API_PROXY_TARGET` só aceita uma origem HTTP sem credenciais, caminho adicional, query ou fragmento.

Assim, a API de voo, o login e o WebSocket permanecem em loopback, sem exposição pelo proxy GPS. O browser usa `/api` e `/ws` através do Vite, sem necessidade de abrir o backend na LAN nem configurar CORS para este fluxo local. O Bearer é validado tanto pelo proxy como pela ingestão do backend.

## 2. Preparação pré-hardware — Windows

### 2.1. Dependências e perfil de bancada

Preparar Docker Desktop com motor local Linux, Node.js **22.12+** com npm, FFmpeg e, para o ESP32, Arduino IDE ou `arduino-cli`. O launcher pode oferecer instalação de dependências em falta e criação do PostgreSQL. Os ficheiros TLS e o perfil privado têm de estar preparados previamente.

Em `central/backend/.env`, conferir estas definições; **não substituir o ficheiro inteiro por este excerto**, para preservar credenciais e outras opções existentes:

```dotenv
HOST=127.0.0.1
PORT=3001
STORAGE=postgres
TT_HTTPS_HOST=<TT_HTTPS_HOST>
TT_HTTPS_PORT=3443
TT_TLS_KEY=.tt-tls/server.key
TT_TLS_CERT=.tt-tls/server.pem
DRONE_ENABLED=false
DRONE_EXECUTION_ENABLED=false
TELLO_ENABLED=false
TELLO_VIDEO_ENABLED=false
TELLO_FLIGHT_ENABLED=false
TELLO_ROUTER_MODE=false
TELLO_HOST=192.168.10.1
TELLO_BIND=<IP_TELLO_USB>
TELLO_LOCAL_PORT=9000
TELLO_KEEPALIVE_COMMAND=command
TELLO_VIDEO_PORT=11111
TELLO_FFMPEG=<CAMINHO_COMPLETO_FFMPEG_EXE>
```

| Definição / ficheiro privado | Verificação |
| --- | --- |
| `DATABASE_URL` | Credenciais locais existentes para PostgreSQL em `127.0.0.1:55432`; o launcher verifica o destino e pede confirmação antes de usar a base Docker se necessário. |
| `DRONE_TT_TOKEN_SHA256` | Manter o hash local correspondente a `<GUARDIAN_DEVICE_TOKEN>`; nunca usar o token em claro nesta variável. Tem de ser SHA-256 hexadecimal válido para iniciar o proxy GPS; a ausência gera um aviso e não impede o dashboard. |
| `TT_TLS_KEY`, `TT_TLS_CERT` | Chave privada e certificado PEM existentes; caminhos relativos são resolvidos a partir de `central/backend`. O SAN do certificado deve incluir o IPv4 `<TT_HTTPS_HOST>`. |
| `central/backend/.tt-tls/ca.pem` | CA que assinou o certificado do proxy; usada pelo teste `curl.exe`. |
| `firmware/tt_gps/guardian_tt_config.h` | Configuração local do ESP32: `GUARDIAN_WIFI_SSID`/`GUARDIAN_WIFI_PASSWORD` da rede A, `GUARDIAN_GPS_URL` igual ao URL HTTPS da tabela, `GUARDIAN_DEVICE_TOKEN`, `GUARDIAN_ROOT_CA` com a CA emissora e `GUARDIAN_ALLOW_HTTP=false`. |
| `TELLO_VIDEO_BIND` | Não utilizado pelo recetor de vídeo: o socket UDP do Node escuta em todas as interfaces. O endereço `TELLO_BIND` continua a fixar o canal de controlo. |
| `TELLO_RELAY_TOKEN` | Usada no modo router/ponte, não no transporte SDK direto deste runbook. Não a mostrar nem a alterar para este teste. |
| `TELLO_LOCAL_PORT` | Porta UDP local fixa do controlo direto, por omissão 9000; diferente de 8890/11111. Se o Tello já estiver a responder a outra porta conhecida, usar essa porta ou reiniciar completamente a sessão do drone antes de escolher uma nova. O diagnóstico CLI aceita `--local-port <PORTA_UDP_LOCAL>`. Não executar diagnóstico e backend simultaneamente na mesma porta. |
| `TELLO_KEEPALIVE_COMMAND` | `command` ou `keepalive`. Usar `command` quando o equipamento não responde ao keepalive nativo: exige sempre um `ok` real. Sem definição explícita, o backend usa `keepalive` no modo direto e `command` na ponte. Os restantes intervalos e proteções são iguais. |
| `TELLO_MOVE_STEP_CM` | Distância dos movimentos manuais, número inteiro entre 20 e 500 cm; por omissão 30. O backend valida e apresenta o valor na consola. |

`DRONE_ENABLED` e `DRONE_EXECUTION_ENABLED` pertencem à integração ArduPilot/SITL e execução de missões; manter ambas `false`, mesmo durante voo manual Tello. `TELLO_ENABLED`, `TELLO_VIDEO_ENABLED` e `TELLO_FLIGHT_ENABLED` controlam separadamente o gateway, o vídeo e os comandos físicos do Tello. Booleanos são as strings exatas `true`/`false`.

Não exportar credenciais/flags para o terminal. Fora do launcher, `node --env-file` dá precedência a variáveis já herdadas do ambiente; executar os comandos seguintes numa sessão sem overrides `TT_*`/`TELLO_*`/`DRONE_*`/`HOST`/`PORT`/`API_PROXY_TARGET`. O launcher limpa as chaves herdadas presentes no perfil antes de iniciar os serviços e restaura o ambiente ao sair.

### 2.2. Regras restritas na Firewall

No PowerShell **como Administrador**, preencher o IP atual da interface A. Executar a criação uma vez; se as regras já existirem, usar os comandos de consulta/ativação abaixo. Se as portas do perfil forem diferentes, adaptar os números nas regras.

```powershell
$gpsIp = '<TT_HTTPS_HOST>'
New-NetFirewallRule -Name 'LoRa Guardian - GPS HTTPS' -DisplayName 'LoRa Guardian - GPS HTTPS' `
  -Direction Inbound -Action Allow -Enabled True -Profile Private,Public `
  -Protocol TCP -LocalPort 3443 -LocalAddress $gpsIp -RemoteAddress LocalSubnet

New-NetFirewallRule -Name 'LoRa Guardian - Tello Estado' -DisplayName 'LoRa Guardian - Tello Estado' `
  -Direction Inbound -Action Allow -Enabled True -Profile Private,Public `
  -Protocol UDP -LocalPort 8890 -LocalAddress '192.0.2.10/24' -RemoteAddress '192.168.10.1'

New-NetFirewallRule -Name 'LoRa Guardian - Tello Video' -DisplayName 'LoRa Guardian - Tello Video' `
  -Direction Inbound -Action Allow -Enabled True -Profile Private,Public `
  -Protocol UDP -LocalPort 11111 -LocalAddress '192.0.2.10/24' -RemoteAddress '192.168.10.1'
```

Não abrir TCP 3001/5173 nem UDP 8889 como serviços de entrada LAN: o backend/dashboard são locais e as respostas SDK correspondem aos pedidos de saída. Políticas de bloqueio adicionais de rede/aplicação podem exigir análise específica, mesmo com estas três regras.

Gestão das regras do projeto, também como Administrador:

```powershell
# Consultar
Get-NetFirewallRule -DisplayName 'LoRa Guardian - *' |
  Select-Object Name, Enabled, Direction, Action, Profile
Get-NetFirewallRule -DisplayName 'LoRa Guardian - *' | Get-NetFirewallAddressFilter
Get-NetFirewallRule -DisplayName 'LoRa Guardian - *' | Get-NetFirewallPortFilter

# Ativar no inicio de uma sessao
Get-NetFirewallRule -DisplayName 'LoRa Guardian - *' | Enable-NetFirewallRule

# Desativar fora das sessoes
Get-NetFirewallRule -DisplayName 'LoRa Guardian - *' | Disable-NetFirewallRule

# Remover definitivamente, apenas quando deixar de ser necessario
Get-NetFirewallRule -DisplayName 'LoRa Guardian - *' | Remove-NetFirewallRule
```

### 2.3. Diagnóstico de leitura e FFmpeg

Na raiz, sem iniciar serviços nem contactar o drone:

```powershell
.\central\verificar-drone.ps1
.\central\iniciar-dashboard.ps1 -ValidateOnly
```

O diagnóstico apresenta `OK` / `AVISO` / `ERRO` para interfaces, TLS, FFmpeg, flags, regras e portas COM. Ausência de adaptador Tello/ESP32 antes de ligar hardware é um aviso esperado. Consultas de Firewall sem permissão são avisos de verificação inconclusiva. `-ValidateOnly` valida o plano do launcher, mas não confirma conectividade ponta-a-ponta.

Para executar especificamente o FFmpeg configurado, lendo o perfil por Node:

```powershell
Push-Location .\central\backend
try {
  @'
import { spawnSync } from "node:child_process";
const binary = process.env.TELLO_FFMPEG || "ffmpeg";
const result = spawnSync(binary, ["-version"], {
  encoding: "utf8", timeout: 10000, windowsHide: true
});
if (result.error || result.status !== 0 || !/^ffmpeg version /m.test(result.stdout || "")) {
  console.error("FFmpeg indisponivel; verificar TELLO_FFMPEG e permissoes.");
  process.exitCode = 1;
} else {
  console.log(result.stdout.split(/\r?\n/, 1)[0]);
}
'@ | node --env-file=.env --input-type=module
  if ($LASTEXITCODE -ne 0) { throw 'Falha no teste FFmpeg.' }
} finally { Pop-Location }
```

Esperado: primeira linha `ffmpeg version ...` e código de saída 0. Não inicia stream nem abre UDP.

### 2.4. POST GPS ponta-a-ponta sem hardware

Ligar a interface A e arrancar primeiro os serviços com o comando da secção 3.2, mantendo os três `TELLO_*_ENABLED=false`. Abrir a página **Drone** como operador. O ESP32 deve estar desligado durante este teste para não intercalar duas origens com o mesmo `deviceId`.

Executar o bloco seguinte **noutro terminal, na raiz**. Lê o token localmente do header privado sem o escrever no histórico ou passá-lo na linha de argumentos do processo curl: o Bearer e o JSON seguem por stdin através de `--config -`. Não acrescentar `-v`, `--trace`, transcrições nem impressões das variáveis privadas.

```powershell
$privateText = $null
$deviceToken = $null
$tokenMatch = $null
$curlConfig = $null
try {
  $gps = node --env-file=central/backend/.env -p `
    'JSON.stringify({host:process.env.TT_HTTPS_HOST,port:process.env.TT_HTTPS_PORT||3443})' |
    ConvertFrom-Json
  if ($LASTEXITCODE -ne 0 -or !$gps.host) { throw 'Perfil GPS invalido.' }
  $privateText = [IO.File]::ReadAllText((Join-Path $PWD 'firmware/tt_gps/guardian_tt_config.h'))
  $tokenMatch = [regex]::Match($privateText, '(?m)^\s*#define\s+GUARDIAN_DEVICE_TOKEN\s+"([^"\r\n]+)"')
  if (!$tokenMatch.Success) { throw 'GUARDIAN_DEVICE_TOKEN nao encontrado no header local.' }
  $deviceToken = $tokenMatch.Groups[1].Value
  if ($deviceToken -notmatch '^[A-Za-z0-9._~\-]{32,249}$') { throw 'Formato local do token inesperado; nao o imprimir.' }

  $json = @{
    deviceId = 'drone-tt-01'
    bootId = [guid]::NewGuid().ToString()
    sequence = 0
    fix = $true
    latitude = 40.6600
    longitude = -7.9100
    altitude = 450.0
    speed = 0.0
    satellites = 10
    hdop = 0.9
    fixAgeMs = 0
    timestamp = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
  } | ConvertTo-Json -Compress

  $escapedJson = $json.Replace('\', '\\').Replace('"', '\"')
  $curlConfig = @(
    'header = "Content-Type: application/json"'
    ('header = "Authorization: Bearer ' + $deviceToken + '"')
    ('data-binary = "' + $escapedJson + '"')
  ) -join "`n"
  $url = 'https://{0}:{1}/api/ingest/drones/drone-tt-01/gps' -f $gps.host, $gps.port
  $curlConfig | curl.exe --disable --config - --ssl-no-revoke `
    --cacert central\backend\.tt-tls\ca.pem --silent --show-error --include `
    --request POST --url $url
  if ($LASTEXITCODE -ne 0) { throw 'Falha de transporte curl; consultar a mensagem sem mostrar o token.' }
} finally {
  Remove-Variable privateText, deviceToken, tokenMatch, curlConfig -ErrorAction SilentlyContinue
}
```

Esperado para a nova amostra: **HTTP 202** e corpo com `"ok":true`, `"duplicate":false` e `receivedAt`. No dashboard, `drone-tt-01` recebe posição e hora de receção. A emissão WebSocket inclui `gpsDrones` para operadores autenticados; não é necessário iniciar sessão no curl com a conta do operador.

Uma única amostra deixa de ter posição recente após cerca de **5 s** e passa a offline aos **10 s** sem novas receções. Reexecutar o bloco gera outro `bootId`; aguardar pelo menos 2 s entre envios. O teste grava uma leitura GPS no backend normal, não é uma simulação descartável. Ao retomar o ESP32, reiniciá-lo para gerar um novo `bootId` e evitar rejeição de um arranque antigo.

O JSON acima contém todos os campos obrigatórios de `droneGps.js`: identificador literal, UUID, sequência inteira, booleano `fix`, coordenadas, altitude, velocidade, satélites, HDOP, idade e timestamp UTC. O schema rejeita campos extra; campos sem leitura usam `null`. Com `fix=false`, posição/altitude/velocidade/HDOP/idade têm de ser `null`. Um timestamp não nulo tem de estar dentro de cinco minutos da hora do servidor.

Reenvio **exatamente igual** da última amostra: HTTP 200 / `duplicate:true`, sem atualizar `lastSeen`. HTTP 401 indica credencial divergente; 422, schema/tempo inválido; 409, sequência/arranque antigo; 429, cadência excessiva; 503, indisponibilidade da ingestão ou do upstream. Um GET a este URL devolve 404 por desenho, não prova avaria do proxy.

## 3. Arranque local e validação do ESP32 `tt_gps`

### 3.1. Rede A e configuração do módulo

No hotspot/router, selecionar **2,4 GHz** e permitir comunicação entre clientes, sem isolamento que impeça o ESP32 de chegar ao PC. Confirmar no Windows o IP configurado no perfil:

```powershell
Get-NetAdapter | Where-Object Status -eq 'Up' |
  Select-Object Name, InterfaceIndex, Status
Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred |
  Select-Object InterfaceAlias, InterfaceIndex, IPAddress, PrefixLength
Get-NetIPAddress -AddressFamily IPv4 -IPAddress '<TT_HTTPS_HOST>'
```

Editar localmente `guardian_tt_config.h` se necessário, preservando o token. `GUARDIAN_GPS_URL` deve apontar para `<TT_HTTPS_HOST>:3443`, não para 3001/5173 nem para a rede `192.168.10.x`. A CA de `GUARDIAN_ROOT_CA` deve validar o certificado/SAN do proxy. Nunca desativar validação TLS para contornar um erro de hora ou certificado.

NEO-M8N: TX do GPS → **GPIO26 / UART2 RX**, GND comum; UART a 9600 baud por omissão (`GUARDIAN_GPS_BAUD`). Usar alimentação e níveis UART adequados ao módulo, compatíveis com 3,3 V. Não reutilizar UART1 interna RX23/TX18 nem os GPIO16/17 da flash para o GPS. O RGB atual é PWM nos GPIO32/33/25, sem dependência `RMTT_Libs`.

### 3.2. Arranque unificado

```powershell
.\central\iniciar-dashboard.ps1
```

Manter este terminal aberto. A ordem é PostgreSQL → backend → proxy GPS → frontend. O launcher lê sempre `central/backend/.env`; o drone integra o dashboard:

| Script / opção | Efeito |
| --- | --- |
| `npm run start:tt:console` | `node --env-file=.env src/index.js`; carrega a configuração única do backend. |
| `npm run start:tt:https` | `node --env-file=.env scripts/tt-gps-https.js`. |
| `-NoBrowser` | Arranca sem abrir o navegador. |
| `-ValidateOnly` | Inspeciona o plano e o perfil sem iniciar serviços, instalar dependências ou contactar hardware. A inspeção do perfil usa as dependências Node já instaladas. |
| `-Demo` | Mesmo `.env`, com override `STORAGE=memory`; restantes opções mantidas. |

O launcher confirma API/armazenamento e proxy do Vite; no resumo imprime os endpoints ativos. Se o IP do hotspot, TLS ou a porta GPS não estiverem disponíveis, avisa e pode manter backend/dashboard ativos **sem o proxy GPS**. Resolver o aviso e reiniciar o launcher; não existe reativação automática do proxy ao ligar o hotspot mais tarde.


Iniciar sessão como **operador** em `http://127.0.0.1:5173` e abrir **Drone**. Se não existir conta, o launcher oferece a sua criação. A conta de técnico não recebe `gpsDrones`. Num segundo terminal, confirmar:

```powershell
Invoke-RestMethod http://127.0.0.1:3001/api/health
Invoke-RestMethod http://127.0.0.1:5173/api/health
Get-NetTCPConnection -State Listen -LocalPort 3001,5173,3443 |
  Select-Object LocalAddress, LocalPort, OwningProcess
```

Esperado no health: `status=ok`, `storage=postgres`. Para confirmar HTTPS de ponta-a-ponta, usar o POST da secção 2.4; a porta à escuta não comprova autenticação, TLS e persistência.

### 3.3. Gravação por Arduino IDE

Abrir `firmware/tt_gps/tt_gps.ino`, com o `guardian_tt_config.h` local preparado. Instalar o core Arduino-ESP32 e a biblioteca **TinyGPSPlus 1.0.3**. O código exige core **2.0.17 ou posterior**, com implementação LEDC distinta para 2.x/3.x; a referência registada no projeto é **3.3.12**.

| Opção Arduino IDE | Valor |
| --- | --- |
| Board | `ESP32 Dev Module` |
| Flash Size | `2MB (16Mb)` |
| Partition Scheme | `Minimal (1.3MB APP/700KB SPIFFS)` |
| Porta | A COM ativa do ESP32, confirmada no diagnóstico/IDE. |
| Serial Monitor | `115200` baud. |

Estas opções de flash/partição correspondem a `esp32:esp32:esp32:FlashSize=2M,PartitionScheme=minimal`, o `default_fqbn` atual de `firmware/tt_gps/sketch.yaml`. O `default_port` do ficheiro é apenas uma referência (`COM3`); não assumir que corresponde ao PC atual. Fechar outros monitores série antes do upload, compilar e gravar.

### 3.4. Gravação por `arduino-cli`

Com `arduino-cli` no PATH e o core/biblioteca instalados, listar portas e obter o FQBN diretamente do ficheiro atual:

```powershell
arduino-cli board list
$com = '<COM_ESP32>'
$fqbnLine = Select-String -Path .\firmware\tt_gps\sketch.yaml -Pattern '^default_fqbn:\s*(.+)$'
$fqbn = $fqbnLine.Matches[0].Groups[1].Value.Trim()
if (!$fqbn) { throw 'default_fqbn nao encontrado.' }
```

Compilar antes do upload; `upload` não compila automaticamente. Os artefactos ficam numa pasta temporária exclusiva, pois contêm credenciais incorporadas. O bloco limpa apenas essa pasta no fim:

```powershell
$buildRoot = Join-Path ([IO.Path]::GetTempPath()) ('guardian-tt-upload-' + [guid]::NewGuid().ToString('N'))
$buildPath = Join-Path $buildRoot 'build'
try {
  arduino-cli compile --fqbn $fqbn --build-path $buildPath .\firmware\tt_gps
  if ($LASTEXITCODE -ne 0) { throw 'Compilacao falhou; nao fazer upload.' }
  arduino-cli upload --fqbn $fqbn --port $com --input-dir $buildPath .\firmware\tt_gps
  if ($LASTEXITCODE -ne 0) { throw 'Upload falhou.' }
  arduino-cli monitor --port $com --config baudrate=115200
} finally {
  $resolved = [IO.Path]::GetFullPath($buildRoot)
  $tempPrefix = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
  if ($resolved.StartsWith($tempPrefix, [StringComparison]::OrdinalIgnoreCase) -and
      (Split-Path $resolved -Leaf).StartsWith('guardian-tt-upload-')) {
    Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction SilentlyContinue
  }
}
```

Sair do monitor com `Ctrl+C`; isso não é o terminal do launcher. Não partilhar os binários. A gravação pode reiniciar o ESP32, mas não autoriza nem envia comandos de voo.

### 3.5. Critérios de aceitação do GPS

| Local | Critério |
| --- | --- |
| Serial a 115200 | Arranque identifica o core/motivo do reset; `GPS UART2 RX buffer requested=2048 actual=2048`. |
| Wi-Fi | `Wi-Fi connected; synchronizing time for HTTPS` e diagnóstico com IPv4 da rede A, gateway e RSSI. Ausência de reconexões/reset contínuos. |
| NMEA e relógio | `passedChecksum` incrementa; avaliar `failedChecksum`. `clock=NTP` ou `clock=GNSS`; `pending` impede HTTPS enquanto a hora não for utilizável. Sem Internet, duas observações UTC GNSS recentes e coerentes podem inicializar o relógio. |
| HTTPS | `GPS HTTP status: 202` aproximadamente a cada 2 s; 200 é possível num reenvio idempotente. Um LED verde sozinho não confirma ingestão. Falhas HTTP incluem um excerto curto de resposta para diagnóstico. |
| Recursos | Métricas a cada 10 s de stack mínima da tarefa HTTPS e heap livre, sem resets repetidos ou degradação contínua. |
| Dashboard operador | `drone-tt-01` online; posição recente e coordenadas a atualizar com fix válido. Sem fix, o backend pode receber 202, mas os campos de posição permanecem nulos e não há posição atual confirmada. |

LED vermelho: sem Wi-Fi; amarelo: Wi-Fi sem fix recente; verde: fix recente. GPS e relógio são independentes do handshake/estado de voo do Tello.

## 4. Bancada DJI Tello sem voo e voo supervisionado

### 4.1. Ligar a interface B, mantendo o voo bloqueado

1. Manter a interface A ativa. Ligar o Tello e ligar **apenas o adaptador Wi-Fi USB** ao SSID do AP do drone.
2. Descobrir o IPv4 realmente atribuído ao PC, sem usar o endereço do drone como bind:

```powershell
Get-NetAdapter | Where-Object Status -eq 'Up' |
  Select-Object Name, InterfaceIndex, Status
Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred |
  Where-Object IPAddress -Like '192.168.10.*' |
  Select-Object InterfaceAlias, InterfaceIndex, IPAddress, PrefixLength
```

3. Atualizar **manualmente apenas as chaves abaixo** em `central/backend/.env`. Se houver várias interfaces `192.168.10.x`, selecionar a que corresponde ao USB. O vídeo escuta em todas as interfaces; `TELLO_VIDEO_BIND` não é utilizado.

```dotenv
TELLO_HOST=192.168.10.1
TELLO_BIND=<IP_TELLO_USB>
TELLO_ROUTER_MODE=false
TELLO_ENABLED=true
TELLO_VIDEO_ENABLED=true
TELLO_FLIGHT_ENABLED=false
DRONE_ENABLED=false
DRONE_EXECUTION_ENABLED=false
```

4. Executar `verificar-drone.ps1`. Parar o launcher anterior com `Ctrl+C` e voltar a executar `iniciar-dashboard.ps1` para carregar as alterações. Nunca arrancar duas instâncias em paralelo. Não usar os botões de configuração router/descoberta neste modo.

### 4.2. Validar primeiro o SDK/estado, depois o vídeo

Na página **Drone**, em **Consola manual Tello**:

1. Carregar em **Testar ligação Tello**. O backend envia `command`, exige `ok` e depois envia `battery?`, exigindo uma percentagem válida. Um gateway desativado não é um diagnóstico bem-sucedido.
2. Conferir separadamente o handshake SDK, bateria com idade própria (`batteryUpdatedAt`), escuta UDP 8890, contagem `statePackets` a incrementar e idade de `lastStateAt`. O diagnóstico pode confirmar SDK/bateria mesmo antes do primeiro pacote: **não aceitar isso como validação do estado 8890**.
3. Observar o **keepalive supervisionado**: com sessão confirmada e polling autenticado do operador, envia o comando configurado em `TELLO_KEEPALIVE_COMMAND` (neste equipamento, `command`) aproximadamente a cada **8 s** pela mesma fila serializada. Suspende ao fim de **25 s sem atividade nas rotas Tello**, ou se a sessão falhar/expirar/ficar incerta. Com o painel aberto, o polling de estado/vídeo conta como atividade; para testar a suspensão, sair da página/fechar todas as consolas Tello e não consultar essas rotas durante mais de 25 s. Voltar à consola e testar a ligação novamente se necessário.
4. Só então carregar em **Iniciar vídeo**; observar imagem MJPEG. O gateway termina o leitor anterior, inicia o FFmpeg na porta UDP de vídeo, espera 250 ms e envia `streamon`. O leitor autenticado está em `/api/tello/video` (via Vite: `http://127.0.0.1:5173/api/tello/video`). **UDP 11111 é a entrada H.264 do Tello; MJPEG é a saída HTTP**.
5. Carregar em **Parar vídeo**; o backend envia `streamoff` e termina o FFmpeg. `streamon`/`streamoff` são enviados sem esperar ACK; um processo ativo não prova que já chegou uma imagem. Verificar imagem, `lastFrameAt` e `lastError`.

O FFmpeg escuta diretamente em `0.0.0.0:TELLO_VIDEO_PORT` com entrada H.264 e limites de sondagem reduzidos; `TELLO_VIDEO_BIND` não é utilizado. Se não chegar um primeiro fotograma em 4 s após `streamon`, o gateway tenta até duas recuperações com `streamoff` e `streamon`, separadas por uma pausa de pelo menos 300 ms. A fila do canal de controlo também aguarda respostas tardias antes de enviar o comando seguinte. Se continuar sem imagem, o processo é libertado e o painel mostra o erro. O stderr e o timestamp do primeiro fotograma são registados no terminal. Ao parar, o FFmpeg recebe `SIGTERM` e, se necessário, `SIGKILL` após 500 ms; o gateway aguarda o encerramento antes de voltar a iniciar. O backend descarta frames JPEG superiores a **4 MiB**.

O estado `signal` em `/api/tello/video/status` distingue `loading`, `live`, `no_signal` e `stopped`: `live` exige um JPEG recebido nos últimos 10 s; não basta o FFmpeg estar ativo. O painel oculta o último frame quando o sinal expira. Avisos de sincronização H.264 não são apresentados como erro fatal; `lastError` indica falta prolongada de frames ou falha do processo, incluindo as últimas linhas de stderr se o FFmpeg terminar inesperadamente. O funcionamento com o fluxo real do equipamento foi validado funcionalmente pelo grupo.

Com `TELLO_FLIGHT_ENABLED=false`, SDK, estado, keepalive e vídeo podem ser testados, mas `takeoff`, movimentos, `stop` e `land` ficam todos bloqueados no servidor. Os comandos físicos não são necessários nesta etapa.

| Verificação de segurança atual | Janela / comportamento |
| --- | --- |
| Sessão SDK recente | Até 15 s desde `lastSeen`, confirmação SDK válida, sem erro/estado incerto. Pacotes de estado só prolongam uma sessão já recente, não criam um handshake. |
| Bateria e estado recentes | 5 s; `battery?` e pacotes 8890 com `bat` atualizam a bateria. Keepalive não renova a leitura de bateria. |
| Bateria para descolar **e mover** | Pelo menos 20%. Antes de `takeoff`, é obrigatório obter uma nova resposta numérica a `battery?`; movimentos usam leitura recente. Bateria baixa ou resposta inválida bloqueia a descolagem. |
| Timeout diagnóstico / keepalive | 2500 ms. |
| Timeout `stop` | 3000 ms. |
| Timeout movimentos | 7000 ms. |
| Timeout `takeoff` / `land` | 15000 ms. |
| Estado físico apresentado | `likely_airborne`, `likely_grounded` ou `unknown`, inferido prudentemente com vários pacotes `h`, `tof`, `time`; um ACK ou altura isolada não prova voo/aterragem. |

Os intervalos/timeouts acima são omissões do construtor do gateway, não variáveis `.env` atualmente expostas pelo `index.js`.

### 4.3. Voo supervisionado — apenas após a bancada passar

Não habilitar voo para resolver falhas de GPS, vídeo ou SDK. Antes de iniciar:

- Confirmar Tello íntegro, bateria **≥ 20% com leitura recente** (preferir carga confortável), área livre, sem pessoas/obstáculos próximos, boa iluminação e solo adequado ao posicionamento visual.
- Ter um operador atento com visão direta do drone e acesso imediato aos controlos. Não tratar GPS do ESP32 como confirmação da posição/estado físico do Tello.
- Exigir handshake recente sem erro, pacotes 8890 contínuos, interface USB correta e nenhum movimento em curso. A imagem deve estar validada se for usada para apoio; não substitui visão direta.
- Com o drone pousado, editar `TELLO_FLIGHT_ENABLED=true` **apenas em `.env`**, mantendo `DRONE_ENABLED=false` e `DRONE_EXECUTION_ENABLED=false`. Reiniciar o launcher e voltar a **Testar ligação Tello** antes de comandar.

Primeiro ciclo: **Descolar → confirmar resultado físico/telemetria → Aterrar → confirmar pouso**. Não empilhar cliques nem repetir automaticamente após timeout. Só depois de um ciclo controlado considerar movimentos individuais na distância configurada.

A API exige a string exata `COMANDAR TELLO <acao>` para cada comando. Os botões pedem confirmação; os atalhos de movimento e rotação enviam a ação imediatamente com a confirmação da API. Parar e Aterrar mantêm confirmação rápida.

| Botão / ação atual | Identificador API | Confirmação exigida |
| --- | --- | --- |
| Descolar | `takeoff` | `COMANDAR TELLO takeoff` |
| Aterrar | `land` | `COMANDAR TELLO land` |
| Parar movimento | `stop` | `COMANDAR TELLO stop` |
| Frente / Trás | `forward` / `back` | `COMANDAR TELLO forward` / `COMANDAR TELLO back` |
| Esquerda / Direita | `left` / `right` | `COMANDAR TELLO left` / `COMANDAR TELLO right` |
| Subir / Descer | `up` / `down` | `COMANDAR TELLO up` / `COMANDAR TELLO down` |
| Rodar 45° esquerda / direita | `ccw_45` / `cw_45` | `COMANDAR TELLO ccw_45` / `COMANDAR TELLO cw_45` |

Atalhos, com foco na consola fora de campos/botões: setas para deslocação, Q/E para rodar, W/S para altitude, Espaço para parar e L para aterrar. Os movimentos usam `TELLO_MOVE_STEP_CM`; os identificadores antigos com sufixo `_20` continuam aceites para compatibilidade.

Em anomalia ou `uncertain`, usar **Parar movimento (`stop`)** e/ou **Aterrar (`land`)** com confirmação rápida de recuperação. Continuam disponíveis com sessão/bateria expiradas, movimento pendente ou resultado incerto, desde que `TELLO_ENABLED=true` e `TELLO_FLIGHT_ENABLED=true`. Mantêm validação da interface/transportes: não garantem recuperação de um drone sem ligação.

`stop`/`land` entram na fila prioritária. Podem interromper a espera pelo ACK de um movimento e invalidam movimentos normais anteriormente enfileirados; não revertem um comando já recebido pelo drone. Um ACK de recuperação não limpa sozinho a incerteza: confirmar a situação física e fazer novo **Testar ligação Tello** antes de novos movimentos.

## 5. Encerramento seguro e resolução de problemas

### 5.1. Fechar uma sessão

1. Se houve voo, **Aterrar** e confirmar fisicamente que pousou e os motores pararam; não encerrar o backend no ar nem depender da suspensão de keepalive como mecanismo de aterragem.
2. **Parar vídeo** e confirmar que o leitor/processo FFmpeg parou.
3. Repor `TELLO_FLIGHT_ENABLED=false` no perfil privado. Esta edição só produz efeito no próximo arranque; não é um bloqueio instantâneo do backend já ativo. Preservar `DRONE_EXECUTION_ENABLED=false`. Para voltar ao perfil sem hardware, repor também `TELLO_ENABLED=false` e `TELLO_VIDEO_ENABLED=false`.
4. `Ctrl+C` **no terminal do launcher**. O `finally` termina as árvores de processos iniciadas por ele — frontend, proxy GPS, backend e descendentes — e restaura o ambiente do terminal. Não usar fecho forçado da janela como substituto deste fluxo. O PostgreSQL/volume permanecem no Docker.
5. Desligar o Tello/ESP32 quando já não forem necessários. Opcionalmente parar/remover o contentor da base, mantendo o volume (não acrescentar `--volumes`):

```powershell
Push-Location .\central\backend
try { npm run db:down } finally { Pop-Location }
```

6. Desativar as regras de entrada do projeto, como Administrador:

```powershell
Get-NetFirewallRule -DisplayName 'LoRa Guardian - *' | Disable-NetFirewallRule
```

7. Conferir portas/processos remanescentes; a consulta pode não devolver linhas se tudo parou. Não terminar processos alheios pelo nome/porta:

```powershell
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object LocalPort -In 3001,5173,3443 |
  Select-Object LocalAddress, LocalPort, OwningProcess
Get-NetUDPEndpoint -ErrorAction SilentlyContinue |
  Where-Object LocalPort -In 8890,11111 |
  Select-Object LocalAddress, LocalPort, OwningProcess
```

### 5.2. Troubleshooting

| Sintoma | Verificação / ação |
| --- | --- |
| IP do hotspot mudou / proxy omitido | Obter o IPv4 ativo; atualizar `TT_HTTPS_HOST`, `GUARDIAN_GPS_URL`, `LocalAddress` da regra TCP e o **SAN do certificado**. Reemitir o certificado se o novo IP não estiver coberto. Se mudar a CA, atualizar também `ca.pem` e `GUARDIAN_ROOT_CA`. Regravar o ESP32 após alterar o header e reiniciar o launcher. Não basta mudar a URL se o certificado ainda só identifica o IP antigo. |
| TLS/HTTPS GPS indisponível | Confirmar chave/certificado existentes, CA correta, SAN, validade temporal e hora no PC/ESP32. `clock=pending` impede o envio HTTPS até NTP/UTC GNSS utilizável. Não usar `--insecure`/`-k`, `setInsecure()` nem HTTP para mascarar isto. |
| `curl.exe`: erro `schannel` de revogação | Usar `--ssl-no-revoke` juntamente com `--cacert central\backend\.tt-tls\ca.pem`, como no teste. A opção desativa a consulta de revogação Schannel neste teste local; mantém validação da cadeia/identidade/validade do certificado. Não resolve CA/SAN errados. |
| HTTP 401 / 422 / 409 / 429 / 503 | 401: verificar correspondência local token/hash, sem os mostrar. 422: todos os campos/tipos, UTC e janela de cinco minutos. 409: novo `bootId` após o teste sintético/reiniciar ESP32; respeitar sequência. 429: aguardar 2 s. 503: backend/upstream, armazenamento e credencial de ingestão configurada. |
| GPS chega por curl mas não pelo ESP32 | Confirmar rede A 2,4 GHz, isolamento de clientes, URL/SAN/CA e relógio. Observar `GPS HTTP status` e métricas série. Sem NMEA, conferir TX GPS → GPIO26 e baud; sem fix pode haver ingestão válida sem posição. |
| Backend aceita GPS, dashboard não atualiza | Entrar como operador, abrir Drone, confirmar ligação `/ws` e proxy Vite `/api`/`/ws` para 3001. A posição perde frescura após 5 s e o drone fica offline aos 10 s sem novas amostras. Não apontar o frontend para 3443: o proxy GPS não serve sessões/dashboard. |
| Upload ESP32 falha / arranque ilegível | Fechar outros monitores COM e conferir porta/cabo/driver. Na IDE tentar **Upload Speed 115200** e **Flash Mode DIO**, mantendo 2 MB / `minimal`. Para CLI, usar o FQBN base com `,UploadSpeed=115200,FlashMode=dio` no compile/upload. Monitor sempre a 115200; não confundir velocidade de upload com baud do GPS. |
| `TELLO_BIND` não pertence a interface IPv4 ativa | Ligar o USB ao AP do Tello, voltar a consultar `Get-NetIPAddress`, corrigir `TELLO_BIND=<IP_TELLO_USB>`, reiniciar. Não usar `192.168.10.1` (IP do drone), `0.0.0.0` ou o IP da rede A como substitutos. |
| Timeout em `command` / `battery?` | Confirmar modo direto, `TELLO_HOST=192.168.10.1`, interface USB, AP e ausência de outro controlador a disputar a sessão. O gateway serializa pedidos; não executar ferramentas SDK concorrentes. Voltar a Testar ligação Tello; não habilitar voo como tentativa de correção. |
| SDK OK, mas `0 pacotes` UDP 8890 | Confirmar `stateListening`, IP USB, regra UDP 8890 e origem `192.168.10.1`; eliminar disputa por 8890. O parser só contabiliza pacotes válidos com `bat` e os intervalos previstos. `battery?` não comprova receção 8890; sem novos pacotes a bateria expira em 5 s. |
| Vídeo sem imagem | Testar SDK primeiro; confirmar `TELLO_VIDEO_ENABLED=true`, caminho FFmpeg, regra/bind UDP 11111, porta livre e `lastError`/`lastFrameAt`. `running` sem imagem não prova receção; UDP não se testa com `Test-NetConnection -Port` (esse teste é TCP). Parar vídeo, corrigir, testar ligação e iniciar vídeo novamente. |
| `uncertain` após timeout/erro/interrupção | Não repetir automaticamente o comando físico. No modo direto, o socket/porta são fixos: um envio com falha ambígua coloca **o canal em quarentena de 30 s**, descartando respostas e recusando novos diagnósticos/movimentos nesse período. `stop`/`land` continuam transmissíveis, mas ficam explicitamente **sem confirmação**: um `ok` antigo não comprova a recuperação. Na ponte mantêm-se sockets separados em quarentena. Confirmar fisicamente o drone; depois da quarentena, recuperar pela ação **Testar ligação Tello** (`POST /api/tello/probe`), com SDK e bateria válidos. Passar 30 s não limpa sozinho a incerteza. Os comandos de vídeo sem ACK têm uma janela de drenagem antes do próximo pedido. |
| Telemetria após timeout | Uma amostra recente recebida após o envio pode indicar altura compatível com descolagem (`h >= 20` ou `tof >= 30`) ou aterragem (`h <= 5`), em centímetros. A consola apresenta essa evidência separadamente; não comprova ACK, nem limpa a quarentena ou o resultado incerto. |
| Bateria antes de descolar | `battery?` baixa ou resposta inválida bloqueia `takeoff`; a supervisão retoma se a sessão se mantiver válida. Um timeout da própria consulta invalida a ligação e coloca o canal em quarentena; nesse caso o keepalive também fica suspenso até um novo diagnóstico após a quarentena. Respostas `error` a comandos físicos são rejeições explícitas, registadas sem marcar o movimento como incerto. |
| Resposta física não reconhecida | É registada como `unconfirmed`, sem afirmar sucesso ou rejeição. A ligação fica inválida e, em modo direto, o canal entra em quarentena antes de novo diagnóstico. |
| Keepalive suspenso / comandos bloqueados | Conferir sessão confirmada, erro/incerteza e atividade autenticada nas rotas Tello nos últimos 25 s. Falha de keepalive invalida a ligação e exige novo diagnóstico. Movimentos/descolagem exigem também bateria fresca ≥20%; não renovar bateria por suposição a partir do keepalive. |
| Porta já ocupada / processo ficou ativo | Usar as consultas de portas acima para identificar o PID; confirmar se pertence a outra sessão antes de atuar. Encerrar a sessão proprietária por `Ctrl+C`. O launcher não termina processos alheios para libertar portas. Os caminhos dos logs backend/frontend/GPS são indicados pelo launcher em erro e ficam na pasta temporária do sistema. |

## 6. Referências verificadas no código

Este runbook descreve o código atual, sem alterar firmware, gateway ou salvaguardas:

| Fonte | Definições verificadas |
| --- | --- |
| [`iniciar-dashboard.ps1`](iniciar-dashboard.ps1) e [`scripts/launcher-drone.js`](backend/scripts/launcher-drone.js) | Ordem de arranque, perfil, validações, omissão do proxy com aviso, encerramento e opções. |
| [`backend/package.json`](backend/package.json) | Scripts de arranque `start:tt:*`, `db:down` e versão mínima Node. |
| [`tt-gps-https.js`](backend/scripts/tt-gps-https.js) e [`gpsProxyTarget.js`](backend/src/drones/gpsProxyTarget.js) | Caminho único, TLS, Bearer e resolução de upstream. |
| [`droneGps.js`](backend/src/drones/droneGps.js) e [`app.js`](backend/src/http/app.js) | Schema, sequência, respostas HTTP, frescura e publicação GPS para operadores. |
| [`index.js`](backend/src/index.js) | Leitura exata das flags Tello/SITL, bind de vídeo e inicialização/encerramento. |
| [`telloGateway.js`](backend/src/drones/telloGateway.js) | SDK, estado 8890, prioridades, bateria, keepalive, timeouts e quarentena. |
| [`telloVideo.js`](backend/src/drones/telloVideo.js) | FFmpeg/UDP, MJPEG HTTP, limite de frames e paragem do processo. |
| [`vite.config.js`](frontend/vite.config.js), [`telloControl.js`](frontend/src/drones/telloControl.js) e [`TelloMissionPanel.jsx`](frontend/src/drones/TelloMissionPanel.jsx) | Proxy API/WS, 9 ações, confirmações, recuperação e leitor de vídeo. |
| [`sketch.yaml`](../firmware/tt_gps/sketch.yaml), [`tt_gps.ino`](../firmware/tt_gps/tt_gps.ino) e [`config.example.h`](../firmware/tt_gps/config.example.h) | FQBN, UART/pinos, AP/ponte, Wi-Fi, relógio GNSS/NTP, HTTPS e métricas. |
| [`verificar-drone.ps1`](verificar-drone.ps1) e [`compose.yaml`](backend/compose.yaml) | Diagnóstico de leitura e publicação local do PostgreSQL. |
