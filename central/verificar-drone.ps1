# Diagnostico local apenas de leitura. Nao inicia servicos nem contacta o Tello.
$ErrorActionPreference = 'Stop'
$backendDir = Join-Path $PSScriptRoot 'backend'
$checks = [Collections.Generic.List[object]]::new()

function Write-Check([string]$Status, [string]$Area, [string]$Message) {
    $checks.Add([pscustomobject]@{ Status = $Status; Area = $Area })
    $color = switch ($Status) { 'OK' { 'Green' } 'AVISO' { 'Yellow' } default { 'Red' } }
    Write-Host "[$Status] ${Area}: $Message" -ForegroundColor $color
}

function Read-DroneSettings([string]$Contents) {
    # Parse quoted/multiline dotenv values as data, never as PowerShell code.
    # Only these non-secret keys are retained; all credentials are discarded.
    $allowed = @('TT_HTTPS_HOST', 'TT_HTTPS_PORT', 'TT_TLS_KEY', 'TT_TLS_CERT',
        'TELLO_FFMPEG', 'TELLO_BIND', 'TELLO_VIDEO_BIND', 'TELLO_VIDEO_PORT', 'TELLO_LOCAL_PORT', 'TELLO_KEEPALIVE_COMMAND', 'TELLO_MOVE_STEP_CM', 'TELLO_ENABLED',
        'TELLO_VIDEO_ENABLED', 'TELLO_FLIGHT_ENABLED', 'DRONE_EXECUTION_ENABLED')
    $settings = @{}
    $pattern = '(?m)^\s*(?:export\s+)?(?<key>[A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?<value>''[^'']*''|"(?:\\.|[^"\\])*"|`[^`]*`|[^\r\n#]*)[^\S\r\n]*(?:#[^\r\n]*)?$'
    foreach ($entry in [regex]::Matches($Contents, $pattern)) {
        $key = $entry.Groups['key'].Value
        if ($allowed -cnotcontains $key) { continue }
        $value = $entry.Groups['value'].Value.Trim()
        if ($value.Length -ge 2 -and $value[0] -in @([char]34, [char]39, [char]96)) {
            $quote = $value[0]
            $value = $value.Substring(1, $value.Length - 2)
            if ($quote -eq [char]34) { $value = $value.Replace('\n', "`n").Replace('\r', "`r") }
        }
        $settings[$key] = $value
    }
    return $settings
}

function Get-Setting($Settings, [string]$Key, [string]$Default) {
    if ($Settings.ContainsKey($Key)) { return $Settings[$Key] }
    return $Default
}

function Resolve-BackendPath([string]$Path) {
    if ([IO.Path]::IsPathRooted($Path)) { return [IO.Path]::GetFullPath($Path) }
    return [IO.Path]::GetFullPath((Join-Path $backendDir $Path))
}

function Get-ActiveIPv4 {
    foreach ($adapter in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($adapter.OperationalStatus -ne [Net.NetworkInformation.OperationalStatus]::Up) { continue }
        foreach ($unicast in $adapter.GetIPProperties().UnicastAddresses) {
            if ($unicast.Address.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetwork) {
                $unicast.Address.IPAddressToString
            }
        }
    }
}

function Test-PortSpec($Specs, [int]$Port) {
    foreach ($spec in $Specs) {
        foreach ($part in ([string]$spec -split ',')) {
            $part = $part.Trim()
            if ($part -eq 'Any' -or $part -eq [string]$Port) { return $true }
            if ($part -match '^(\d+)-(\d+)$' -and $Port -ge [int]$Matches[1] -and $Port -le [int]$Matches[2]) { return $true }
        }
    }
    return $false
}

function Test-FirewallPorts($Targets) {
    try {
        # ActiveStore merges the local/effective policies. Do not change rules.
        $filters = @(Get-NetFirewallPortFilter -PolicyStore ActiveStore -ErrorAction Stop)
        foreach ($target in $Targets) {
            $allow = 0; $block = 0
            foreach ($filter in $filters) {
                if ([string]$filter.Protocol -notin @($target.Protocol, $target.Number, 'Any', '256')) { continue }
                if (!(Test-PortSpec $filter.LocalPort $target.Port)) { continue }
                $rules = @(Get-NetFirewallRule -AssociatedNetFirewallPortFilter $filter -ErrorAction Stop |
                    Where-Object { $_.Direction -eq 'Inbound' -and $_.Enabled -eq 'True' })
                $allow += @($rules | Where-Object { $_.Action -eq 'Allow' }).Count
                $block += @($rules | Where-Object { $_.Action -eq 'Block' }).Count
            }
            $label = "Firewall $($target.Protocol)/$($target.Port)"
            if ($block -gt 0) { Write-Check 'AVISO' $label "$allow regra(s) Allow e $block Block de entrada habilitadas; verificar possiveis bloqueios." }
            elseif ($allow -gt 0) { Write-Check 'OK' $label "$allow regra(s) Allow de entrada habilitadas encontrada(s)." }
            else { Write-Check 'AVISO' $label 'Nenhuma regra Allow de entrada habilitada encontrada.' }
        }
        Write-Host '  Firewall: a existencia de regras nao comprova acesso; conferir perfis, enderecos, aplicacoes e servicos abrangidos.'
    } catch {
        foreach ($target in $Targets) {
            Write-Check 'AVISO' "Firewall $($target.Protocol)/$($target.Port)" 'Consulta indisponivel ou sem permissao; nao foi possivel confirmar as regras.'
        }
    }
}

function Test-Ffmpeg([string]$ConfiguredPath) {
    $process = $null
    try {
        if ([string]::IsNullOrWhiteSpace($ConfiguredPath)) { throw 'Empty' }
        if ($ConfiguredPath -match '[/\\]' -or [IO.Path]::IsPathRooted($ConfiguredPath)) {
            $binary = Resolve-BackendPath $ConfiguredPath
            if (!(Test-Path -LiteralPath $binary -PathType Leaf)) { throw 'Missing' }
        } else {
            $binary = (Get-Command $ConfiguredPath -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
        }
        $info = [Diagnostics.ProcessStartInfo]::new()
        $info.FileName = $binary
        $info.Arguments = '-version'
        $info.UseShellExecute = $false
        $info.CreateNoWindow = $true
        $info.RedirectStandardOutput = $true
        $info.RedirectStandardError = $true
        $info.WorkingDirectory = $backendDir
        $process = [Diagnostics.Process]::new()
        $process.StartInfo = $info
        if (!$process.Start()) { throw 'Start failed' }
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        if (!$process.WaitForExit(10000)) {
            $process.Kill()
            $process.WaitForExit()
            Write-Check 'ERRO' 'FFmpeg' 'TELLO_FFMPEG -version excedeu 10 segundos; processo de diagnostico terminado.'
            return
        }
        $output = $stdout.GetAwaiter().GetResult()
        $null = $stderr.GetAwaiter().GetResult()
        # Never echo raw binary output (which may contain paths or credentials).
        if ($process.ExitCode -eq 0 -and $output -match '(?m)^ffmpeg version ([nN0-9][A-Za-z0-9._+\-]{0,80})(?:\s|$)') {
            Write-Check 'OK' 'FFmpeg' "TELLO_FFMPEG existe e executa -version (versao $($Matches[1]))."
        } else { Write-Check 'ERRO' 'FFmpeg' 'O binario nao confirmou uma versao FFmpeg valida com exit code 0.' }
    } catch { Write-Check 'ERRO' 'FFmpeg' 'TELLO_FFMPEG nao encontrado ou nao executavel com -version; verificar caminho e permissoes.' }
    finally { if ($process) { $process.Dispose() } }
}

Write-Host 'LoRa Guardian - diagnostico pre-hardware (apenas leitura)'
Write-Host 'Nao inicia backend/proxy/video, nao altera flags e nao envia pacotes ao drone.'
$settings = @{}
try {
    $settings = Read-DroneSettings ([IO.File]::ReadAllText((Join-Path $backendDir '.env.drone-tt')))
    Write-Check 'OK' 'Configuracao' '.env.drone-tt lido; credenciais omitidas.'
} catch { Write-Check 'ERRO' 'Configuracao' 'Nao foi possivel ler central/backend/.env.drone-tt.' }

$hostIp = Get-Setting $settings 'TT_HTTPS_HOST' ''
$parsedIp = $null
$validHost = [Net.IPAddress]::TryParse($hostIp, [ref]$parsedIp) -and
    $parsedIp.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetwork -and
    $parsedIp.IPAddressToString -ceq $hostIp -and $hostIp -ne '0.0.0.0'
$activeIps = @()
$networkKnown = $false
try { $activeIps = @(Get-ActiveIPv4 | Select-Object -Unique); $networkKnown = $true }
catch { Write-Check 'AVISO' 'Interfaces' 'Nao foi possivel consultar as interfaces de rede locais.' }
if (!$validHost) { Write-Check 'ERRO' 'Hotspot/LAN' 'TT_HTTPS_HOST deve indicar um IPv4 local especifico.' }
elseif (!$networkKnown) { Write-Check 'AVISO' 'Hotspot/LAN' 'Nao foi possivel confirmar a interface de TT_HTTPS_HOST.' }
elseif ($activeIps -contains $hostIp) { Write-Check 'OK' 'Hotspot/LAN' "TT_HTTPS_HOST=$hostIp presente numa interface ativa." }
else { Write-Check 'AVISO' 'Hotspot/LAN' "TT_HTTPS_HOST=$hostIp ausente das interfaces ativas; ligar hotspot/LAN antes do proxy GPS." }

foreach ($key in @('TT_TLS_KEY', 'TT_TLS_CERT')) {
    $fallback = if ($key -eq 'TT_TLS_KEY') { '.tt-tls/server.key' } else { '.tt-tls/server.pem' }
    try {
        $file = Get-Setting $settings $key $fallback
        if ([string]::IsNullOrWhiteSpace($file)) { throw 'Empty' }
        $file = Resolve-BackendPath $file
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Missing' }
        Write-Check 'OK' $key 'Ficheiro TLS existente (caminho relativo a central/backend quando aplicavel).'
    } catch { Write-Check 'ERRO' $key 'Ficheiro TLS em falta ou caminho invalido; conteudo nao apresentado.' }
}

Test-Ffmpeg (Get-Setting $settings 'TELLO_FFMPEG' 'ffmpeg')

$telloIps = @($activeIps | Where-Object { $_ -match '^192\.168\.10\.(\d{1,3})$' -and [int]$Matches[1] -ge 2 -and [int]$Matches[1] -le 254 })
$bind = Get-Setting $settings 'TELLO_BIND' ''
if (!$telloIps.Count) { Write-Check 'AVISO' 'Interface Tello' 'Sem IPv4 local ativo 192.168.10.x (PC: .2 a .254); ligar o adaptador Wi-Fi USB ao AP do Tello.' }
elseif ($telloIps -contains $bind) { Write-Check 'OK' 'Interface Tello' "TELLO_BIND=$bind coincide com um IPv4 ativo na rede direta do Tello." }
elseif ($telloIps.Count -eq 1) { Write-Check 'AVISO' 'Interface Tello' "TELLO_BIND nao coincide. Atualizar manualmente .env.drone-tt para TELLO_BIND=$($telloIps[0])" }
else {
    Write-Check 'AVISO' 'Interface Tello' 'TELLO_BIND nao coincide; escolher o IPv4 do adaptador USB correto entre os seguintes:'
    foreach ($address in $telloIps) { Write-Host "  TELLO_BIND=$address" }
}
if ($settings.ContainsKey('TELLO_VIDEO_BIND')) { Write-Check 'AVISO' 'Interface video' 'TELLO_VIDEO_BIND deixa de ser usado: o Node escuta em todas as interfaces.' }
else { Write-Check 'OK' 'Interface video' 'Node escuta em todas as interfaces; confirmar sinal no painel apos iniciar o stream.' }

$localPort = 0
$videoPort = 0
$validVideoPort = [int]::TryParse((Get-Setting $settings 'TELLO_VIDEO_PORT' '11111'), [ref]$videoPort)
if (![int]::TryParse((Get-Setting $settings 'TELLO_LOCAL_PORT' '9000'), [ref]$localPort) -or $localPort -lt 1 -or $localPort -gt 65535 -or $localPort -eq 8890 -or ($validVideoPort -and $localPort -eq $videoPort)) {
    Write-Check 'ERRO' 'TELLO_LOCAL_PORT' 'Porta local invalida ou em conflito com estado/video.'
} else { Write-Check 'OK' 'TELLO_LOCAL_PORT' "Porta UDP local fixa: $localPort." }
$supervision = Get-Setting $settings 'TELLO_KEEPALIVE_COMMAND' 'keepalive'
if ($supervision -cnotin @('command', 'keepalive')) { Write-Check 'ERRO' 'TELLO_KEEPALIVE_COMMAND' 'Esperado command ou keepalive.' }
else { Write-Check 'OK' 'TELLO_KEEPALIVE_COMMAND' "Supervisao configurada: $supervision." }
$step = 0
if (![int]::TryParse((Get-Setting $settings 'TELLO_MOVE_STEP_CM' '30'), [ref]$step) -or $step -lt 20 -or $step -gt 500) { Write-Check 'ERRO' 'TELLO_MOVE_STEP_CM' 'Distancia invalida; esperado inteiro entre 20 e 500 cm.' }
else { Write-Check 'OK' 'TELLO_MOVE_STEP_CM' "Distancia por movimento: $step cm." }

foreach ($key in @('TELLO_ENABLED', 'TELLO_VIDEO_ENABLED', 'TELLO_FLIGHT_ENABLED', 'DRONE_EXECUTION_ENABLED')) {
    $value = Get-Setting $settings $key ''
    if ($value -cnotin @('true', 'false')) { Write-Check 'ERRO' $key 'Valor ausente/invalido; definir explicitamente true ou false no ficheiro.' }
    elseif ($value -ceq 'true') {
        $message = if ($key -eq 'TELLO_FLIGHT_ENABLED') { 'true - CONTROLO DE VOO ATIVADO; confirmar intencao antes de arrancar o backend.' } else { 'true - funcionalidade habilitada no perfil; este diagnostico nao a executa.' }
        Write-Check 'AVISO' $key $message
    } else { Write-Check 'OK' $key 'false - desativado no perfil.' }
}

$targets = @([pscustomobject]@{ Key='TT_HTTPS_PORT'; Default=3443; Protocol='TCP'; Number='6' },
    [pscustomobject]@{ Key='TELLO_VIDEO_PORT'; Default=11111; Protocol='UDP'; Number='17' })
$firewallTargets = @([pscustomobject]@{ Port=8890; Protocol='UDP'; Number='17' })
if ($localPort -ge 1 -and $localPort -le 65535) { $firewallTargets += [pscustomobject]@{ Port=$localPort; Protocol='UDP'; Number='17' } }
foreach ($target in $targets) {
    $port = 0
    if (![int]::TryParse((Get-Setting $settings $target.Key ([string]$target.Default)), [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
        Write-Check 'ERRO' $target.Key 'Porta invalida; esperado inteiro entre 1 e 65535.'
    } else { $firewallTargets += [pscustomobject]@{ Port=$port; Protocol=$target.Protocol; Number=$target.Number } }
}
Test-FirewallPorts $firewallTargets

try {
    $ports = @([IO.Ports.SerialPort]::GetPortNames() | Where-Object { $_ -match '^COM\d+$' } | Sort-Object -Unique)
    if ($ports.Count) { Write-Check 'OK' 'Portas serie' ($ports -join ', '); Write-Host '  Confirmar a porta do ESP32 ligando/desligando o USB antes de arduino-cli upload.' }
    else { Write-Check 'AVISO' 'Portas serie' 'Nenhuma porta COM encontrada; ligar o ESP32 e verificar cabo/driver USB.' }
} catch { Write-Check 'AVISO' 'Portas serie' 'Consulta COM indisponivel; verificar no Gestor de Dispositivos.' }

$ok = @($checks | Where-Object { $_.Status -eq 'OK' }).Count
$warnings = @($checks | Where-Object { $_.Status -eq 'AVISO' }).Count
$errors = @($checks | Where-Object { $_.Status -eq 'ERRO' }).Count
Write-Host "Resumo: $ok OK | $warnings AVISO | $errors ERRO. Nenhum ficheiro ou flag foi alterado."
if ($errors) { exit 1 }
exit 0
